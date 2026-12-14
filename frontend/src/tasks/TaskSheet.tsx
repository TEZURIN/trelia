// Задача: название, описание, срок и время, приоритет, проект, теги, повтор, подзадачи.
// «Это платёж» — сумма, счёт, категория и окончание (макет 8): бессрочно / до даты / число платежей.
// Для слов «кредит», «рассрочка», «ипотека» сразу предлагается число платежей (SPEC.md 2.4.2).
import { useState } from 'react'
import { Calendar, Check, Clock, Plus, Trash2, X } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { parseTyped } from '../money/calc'
import { convertMinor, rateOf } from '../money/fx'
import { useFx } from '../money/fxStore'
import { currencyDigits, currencySymbol, formatMoney, formatPlain } from '../money/currency'
import { useMoneySettings } from '../money/model'
import type { Account, Category } from '../money/stats'
import { todayIso } from '../money/stats'
import { newId, removeObj, save, useObjects } from '../store'
import { toast } from '../toast'
import type { Priority, Project, Task } from './lists'
import { type EndRule, type Recurrence, addDays, nextDue, weekday } from './recur'
import { dueLabel } from './format'

export type TaskDraft = { task?: Task; defaults?: Partial<Task> }

export function TaskSheet({ draft, onClose }: { draft: TaskDraft | null; onClose: () => void }) {
  return (
    <Sheet open={!!draft} onClose={onClose} title={draft?.task ? 'Задача' : 'Новая задача'}>
      {draft && <TaskForm key={draft.task?.id ?? 'new'} draft={draft} onDone={onClose} />}
    </Sheet>
  )
}

type RecurKind = 'none' | Recurrence['kind']
const RECUR: [RecurKind, string][] = [
  ['none', 'Не повторять'],
  ['daily', 'Каждый день'],
  ['weekly', 'По дням недели'],
  ['monthly', 'Каждый месяц'],
  ['yearly', 'Каждый год'],
  ['after', 'Через N дней после выполнения'],
]
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
const LOAN = /кредит|рассрочк|ипотек/i
// Зарплата и похожее — поступление: при отметке запишется доход.
const SALARY = /зарплат|аванс|получк|стипенди|пенси/i

function TaskForm({ draft, onDone }: { draft: TaskDraft; onDone: () => void }) {
  const t = draft.task
  const d = draft.defaults ?? {}
  const today = todayIso()
  const [id] = useState(() => t?.id ?? newId())
  const projects = (useObjects<Project>('project') ?? []).filter((p) => !p.archived).sort((a, b) => a.order - b.order)
  const allAccounts = (useObjects<Account>('account') ?? []).filter((a) => !a.archived)
  const allCats = (useObjects<Category>('category') ?? []).filter((c) => !c.archived).sort((a, b) => a.order - b.order)
  const subtasks = (useObjects<Task>('task') ?? []).filter((x) => x.parent_id === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))
  const { main_currency, currencies } = useMoneySettings()
  const fx = useFx()

  const [title, setTitle] = useState(t?.title ?? d.title ?? '')
  const [note, setNote] = useState(t?.note_md ?? '')
  const [showNote, setShowNote] = useState(!!t?.note_md)
  const [due, setDue] = useState<string | undefined>(t ? t.due_date : (d.due_date ?? undefined))
  const [time, setTime] = useState(t?.due_time ?? '')
  const [priority, setPriority] = useState<Priority>(t?.priority ?? 4)
  const [projectId, setProjectId] = useState(t?.project_id ?? d.project_id ?? '')
  // Платёж в общем проекте — со счетов и по категориям группы (SPEC.md 5.9).
  const scope = projects.find((p) => p.id === projectId)?._space ?? ''
  const accounts = allAccounts.filter((a) => a._space === scope)
  const allCategories = allCats.filter((c) => c._space === scope)
  const [tags, setTags] = useState((t?.tags ?? []).map((x) => `#${x}`).join(' '))
  const [recKind, setRecKind] = useState<RecurKind>(t?.recurrence?.kind ?? 'none')
  const [weekDays, setWeekDays] = useState<number[]>(t?.recurrence?.kind === 'weekly' ? t.recurrence.days : [weekday(due ?? today)])
  const [afterDays, setAfterDays] = useState(t?.recurrence?.kind === 'after' ? t.recurrence.days : 7)
  const [isPayment, setIsPayment] = useState(!!t?.amount)
  const [payKind, setPayKind] = useState<'expense' | 'income'>(t?.pay_kind ?? 'expense')
  const categories = allCategories.filter((c) => c.kind === payKind)
  const [accountId, setAccountId] = useState(t?.account_id ?? accounts[0]?.id ?? '')
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0]
  // Валюта платежа своя (подписка 10 $ со счёта в рублях): при оплате пересчёт по курсу дня (tasks/actions.ts).
  const [payCurrency, setPayCurrency] = useState<string | null>(t?.amount ? (t.currency ?? null) : null)
  const currency = payCurrency ?? account?.currency ?? main_currency
  const [amount, setAmount] = useState(t?.amount ? formatPlain(t.amount, currency).replace(/\s/g, '') : '')
  const [categoryId, setCategoryId] = useState(t?.category_id ?? '')
  const [endMode, setEndMode] = useState<EndRule['mode']>(t?.end?.mode ?? 'never')
  const [endCount, setEndCount] = useState(t?.end?.mode === 'count' ? t.end.count : 12)
  const [endDate, setEndDate] = useState(t?.end?.mode === 'date' ? t.end.until : addDays(today, 365))
  const [newSub, setNewSub] = useState('')
  const [error, setError] = useState('')

  // Число месяца для повтора: срок не трогали — прежнее (31-е, сдвинутое на 30-е, остаётся 31-м; 29 февраля — 29-м).
  const anchorDay = (kind: 'monthly' | 'yearly') => {
    const was = t?.recurrence?.kind === kind ? (t.recurrence as { day?: number }).day : undefined
    return was && due === t?.due_date ? was : Number((due ?? today).slice(8, 10))
  }
  const recurrence: Recurrence | undefined =
    recKind === 'none'
      ? undefined
      : recKind === 'weekly'
        ? { kind: 'weekly', days: weekDays.length ? [...weekDays].sort() : [weekday(due ?? today)] }
        : recKind === 'monthly' || recKind === 'yearly'
          ? { kind: recKind, day: anchorDay(recKind) }
          : recKind === 'after'
            ? { kind: 'after', days: Math.max(1, afterDays) }
            : { kind: recKind }
  const end: EndRule | undefined = !recurrence ? undefined : endMode === 'count' ? { mode: 'count', count: Math.max(1, endCount) } : endMode === 'date' ? { mode: 'date', until: endDate } : { mode: 'never' }
  const amountMinor = isPayment ? parseTyped(amount, currencyDigits(currency)) : null

  const onTitle = (v: string) => {
    setTitle(v)
    // Кредит/рассрочка/ипотека — сразу число платежей (пока пользователь сам не выбрал другое).
    if (!t && LOAN.test(v) && endMode === 'never') {
      setIsPayment(true)
      setEndMode('count')
      if (recKind === 'none') setRecKind('monthly')
    }
    if (!t && SALARY.test(v) && !isPayment) {
      setIsPayment(true)
      setPayKind('income')
      setCategoryId('')
      if (recKind === 'none') setRecKind('monthly')
    }
  }

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!title.trim()) return setError('Как назвать задачу?')
    if (isPayment && !(amountMinor && amountMinor > 0)) return setError(amount.trim() ? 'Сумма — число, например 1500 или 1 500,50.' : 'Введите сумму платежа.')
    if (recurrence && !due) return setError('Для повтора нужен срок — с какого дня начать.')
    const tagList = [...new Set(tags.split(/[\s,]+/).map((x) => x.replace(/^#/, '').trim().toLowerCase()).filter(Boolean))]
    await save('task', id, {
      title: title.trim(),
      note_md: note.trim(),
      due_date: due ?? null,
      due_time: due && time ? time : null,
      priority,
      project_id: projectId || null,
      tags: tagList,
      recurrence: recurrence ?? null,
      end: end ?? null,
      amount: isPayment ? amountMinor : null,
      pay_kind: isPayment && payKind === 'income' ? 'income' : null,
      currency: isPayment ? currency : null,
      account_id: isPayment ? (account?.id ?? null) : null,
      category_id: isPayment ? categoryId || null : null,
      paid: t?.paid ?? 0,
      parent_id: t?.parent_id ?? d.parent_id ?? null,
    })
    onDone()
    const project = projects.find((p) => p.id === projectId)
    if (!t) toast(due ? `Задача на ${dueLabel(due, today)}` : project ? `Задача в проекте «${project.name}»` : 'Задача во «Входящих»')
  }

  const addSub = async () => {
    const v = newSub.trim()
    if (!v) return
    // Подзадачи сохраняются сразу; родитель — тоже, чтобы им было к чему относиться.
    if (!t && title.trim()) await save('task', id, { title: title.trim(), priority, due_date: due ?? null, project_id: projectId || null })
    await save('task', newId(), { title: v, parent_id: id, priority: 4, order: subtasks.length })
    setNewSub('')
  }

  // Сводка платежа: «12 платежей · последний 15 ноя 2027 · всего 29 880 ₽».
  let summary = ''
  if (isPayment && amountMinor && recurrence && due && endMode !== 'never') {
    let last = due
    let n = 1
    const paid = t?.paid ?? 0
    for (let k = paid + 1; k < 600; k++) {
      if (endMode === 'count' && k >= endCount) break
      const nx = nextDue(recurrence, last, last)
      if (endMode === 'date' && nx > endDate) break
      last = nx
      n++
    }
    summary = `${endMode === 'count' ? `Осталось платежей: ${n}` : `Платежей до конца: ${n}`} · последний ${dueLabel(last, today)} · всего ${formatMoney(amountMinor * n, currency)}`
  }

  return (
    <form className="task-form stack" onSubmit={submit}>
      <textarea className="title-input" rows={1} value={title} onChange={(e) => onTitle(e.target.value)} placeholder="Что сделать?" enterKeyHint="done" aria-label="Название" />
      {showNote ? (
        <label className="field">
          <span>Описание (Markdown)</span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      ) : (
        <button type="button" className="link-btn align-start" onClick={() => setShowNote(true)}>
          + Описание
        </button>
      )}

      <div className="field">
        <span className="field-label">Срок</span>
        <div className="chips-wrap">
          <button type="button" className="chip" aria-pressed={due === today} onClick={() => setDue(today)}>
            Сегодня
          </button>
          <button type="button" className="chip" aria-pressed={due === addDays(today, 1)} onClick={() => setDue(addDays(today, 1))}>
            Завтра
          </button>
          <label className="chip chip-select" aria-pressed={!!due && due !== today && due !== addDays(today, 1)}>
            <Calendar size={15} aria-hidden />
            <span>{due && due !== today && due !== addDays(today, 1) ? dueLabel(due, today) : 'Дата'}</span>
            <input type="date" aria-label="Дата" value={due ?? ''} onChange={(e) => setDue(e.target.value || undefined)} />
          </label>
          {due && (
            <label className="chip chip-select" aria-pressed={!!time}>
              <Clock size={15} aria-hidden />
              <span>{time || 'Время'}</span>
              <input type="time" aria-label="Время" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          )}
          {due && (
            <button type="button" className="chip" aria-label="Без срока" onClick={() => { setDue(undefined); setTime('') }}>
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div className="field">
        <span className="field-label">Приоритет</span>
        <div className="chips-wrap" role="radiogroup" aria-label="Приоритет">
          {([1, 2, 3, 4] as const).map((p) => (
            <button type="button" key={p} role="radio" aria-checked={priority === p} className={`chip prio prio-${p}`} onClick={() => setPriority(p)}>
              {p === 4 ? 'Обычный' : `!${p}`}
            </button>
          ))}
        </div>
      </div>

      <div className="two-col">
        <label className="field">
          <span>Проект</span>
          <select className="select" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Входящие</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Теги</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#ремонт #дом" autoCapitalize="none" />
        </label>
      </div>

      <label className="field">
        <span>Повтор</span>
        <select className="select" value={recKind} onChange={(e) => setRecKind(e.target.value as RecurKind)}>
          {RECUR.map(([k, label]) => (
            <option key={k} value={k}>
              {k === 'monthly' && due ? `Каждый месяц, ${Number(due.slice(8, 10))} числа` : label}
            </option>
          ))}
        </select>
      </label>
      {recKind === 'weekly' && (
        <div className="weekdays" role="group" aria-label="Дни недели">
          {WD.map((w, i) => (
            <button type="button" key={w} className="chip" aria-pressed={weekDays.includes(i + 1)} onClick={() => setWeekDays((ds) => (ds.includes(i + 1) ? ds.filter((x) => x !== i + 1) : [...ds, i + 1]))}>
              {w}
            </button>
          ))}
        </div>
      )}
      {recKind === 'after' && (
        <label className="field">
          <span>Через сколько дней</span>
          <input type="number" inputMode="numeric" min={1} max={365} value={afterDays} onChange={(e) => setAfterDays(Number(e.target.value))} />
        </label>
      )}

      <label className="switch-row">
        <span className="grow">
          <span className="strong">Это платёж</span>
          <span className="sub block">При отметке «выполнено» операция запишется сама</span>
        </span>
        <input type="checkbox" role="switch" checked={isPayment} onChange={(e) => setIsPayment(e.target.checked)} />
      </label>
      {isPayment && (
        <div className="payment card card-pad stack">
          <div className="seg" role="radiogroup" aria-label="Вид платежа">
            {(
              [
                ['expense', 'Расход'],
                ['income', 'Доход'],
              ] as const
            ).map(([k, label]) => (
              <button
                type="button"
                key={k}
                role="radio"
                aria-checked={payKind === k}
                onClick={() => {
                  setPayKind(k)
                  if (allCategories.find((c) => c.id === categoryId)?.kind !== k) setCategoryId('')
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="two-col">
            <div className="field">
              <span>Сумма</span>
              <div className="pay-amount">
                <input inputMode="decimal" aria-label="Сумма" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
                <select className="select" aria-label="Валюта платежа" value={currency} onChange={(e) => setPayCurrency(e.target.value)}>
                  {[...new Set([currency, ...(account ? [account.currency] : []), main_currency, ...currencies])].map((c) => (
                    <option key={c} value={c}>
                      {currencySymbol(c)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="field">
              <span>Счёт</span>
              <select className="select" value={account?.id ?? ''} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {a.currency}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {account && currency !== account.currency && (
            <p className="sub pay-fx">
              Спишется в {currencySymbol(account.currency)} по курсу на день оплаты
              {amountMinor && rateOf(currency, account.currency, fx) ? <span className="num"> — сейчас ≈ {formatMoney(convertMinor(amountMinor, currency, account.currency, rateOf(currency, account.currency, fx)!), account.currency)}</span> : null}
            </p>
          )}
          <label className="field">
            <span>Категория</span>
            <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Без категории</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {recurrence && (
            <>
              <div className="seg" role="radiogroup" aria-label="Окончание">
                {(
                  [
                    ['never', 'Бессрочно'],
                    ['date', 'До даты'],
                    ['count', 'Число платежей'],
                  ] as const
                ).map(([m, label]) => (
                  <button type="button" key={m} role="radio" aria-checked={endMode === m} onClick={() => setEndMode(m)}>
                    {label}
                  </button>
                ))}
              </div>
              {endMode === 'count' && (
                <div className="stepper-row">
                  <span className="grow">Платежей всего</span>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label="Меньше" onClick={() => setEndCount((n) => Math.max(1, n - 1))}>
                    −
                  </button>
                  <b className="num stepper-v">{endCount}</b>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label="Больше" onClick={() => setEndCount((n) => Math.min(600, n + 1))}>
                    +
                  </button>
                </div>
              )}
              {endMode === 'date' && (
                <label className="field">
                  <span>Последний платёж не позже</span>
                  <input type="date" value={endDate} onChange={(e) => e.target.value && setEndDate(e.target.value)} />
                </label>
              )}
              {summary && <p className="small muted">{summary}</p>}
            </>
          )}
        </div>
      )}

      <div className="field">
        <span className="field-label">Подзадачи</span>
        {subtasks.length > 0 && (
          <div className="card subtasks">
            {subtasks.map((s) => (
              <div key={s.id} className={`sub-row${s.done_at ? ' done' : ''}`}>
                <button type="button" className="check p4 sm" aria-pressed={!!s.done_at} aria-label={s.done_at ? `Вернуть: ${s.title}` : `Выполнить: ${s.title}`} onClick={() => void save('task', s.id, { done_at: s.done_at ? null : new Date().toISOString() })}>
                  <Check size={12} strokeWidth={3} aria-hidden />
                </button>
                <span className="grow">{s.title}</span>
                <button type="button" className="icon-btn icon-btn-sm" aria-label={`Удалить подзадачу ${s.title}`} onClick={() => void removeObj(s.id)}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="add-sub">
          <input
            value={newSub}
            onChange={(e) => setNewSub(e.target.value)}
            placeholder="Добавить подзадачу"
            aria-label="Новая подзадача"
            enterKeyHint="enter"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void addSub()
              }
            }}
          />
          <button type="button" className="icon-btn icon-btn-sm" aria-label="Добавить подзадачу" onClick={() => void addSub()}>
            <Plus size={16} />
          </button>
        </div>
      </div>

      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-block">{t ? 'Сохранить' : 'Добавить задачу'}</button>
      {t && (
        <button
          type="button"
          className="btn btn-ghost btn-block danger-text"
          onClick={() => {
            void removeObj(t.id)
            for (const s of subtasks) void removeObj(s.id)
            onDone()
            toast('Задача в корзине', { action: { label: 'Отменить', onClick: () => void Promise.all([save('task', t.id, { deleted: false }), ...subtasks.map((s) => save('task', s.id, { deleted: false }))]) } })
          }}
        >
          <Trash2 size={18} aria-hidden /> Удалить задачу
        </button>
      )}
    </form>
  )
}
