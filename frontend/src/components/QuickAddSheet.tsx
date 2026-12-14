// Быстрый ввод (SPEC.md 2.4.1): одна строка для всего. Фраза разбирается на устройстве по мере набора,
// под строкой — «Похоже на …» с распознанным; тип и категорию можно поправить одним касанием,
// ничего не сохраняется без нажатия. Исправления запоминаются (parse_hint) и синхронизируются.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, Clock, Flag, FolderOpen, Hash, Repeat, Sparkles } from 'lucide-react'

import { formatMoney } from '../money/currency'
import { convertMinor, rateFields, rateOf } from '../money/fx'
import { useFx } from '../money/fxStore'
import { useMoneySettings } from '../money/model'
import { type Account, type Category, todayIso } from '../money/stats'
import { createNote } from '../notes/model'
import { learn, type ParseHint } from '../quick/hints'
import { type QuickKind, parseQuick } from '../quick/parse'
import { newId, removeObj, save, useObjects } from '../store'
import { dueLabel } from '../tasks/format'
import type { Project } from '../tasks/lists'
import { describeRecurrence } from '../tasks/recur'
import { toast } from '../toast'
import { Sheet } from './Sheet'
import { budgetNotice } from '../money/budgets'

const KINDS: [QuickKind, string][] = [
  ['expense', 'Расход'],
  ['income', 'Доход'],
  ['task', 'Задача'],
  ['note', 'Заметка'],
]
const LOOKS: Record<QuickKind, string> = { expense: 'Похоже на расход', income: 'Похоже на доход', task: 'Похоже на задачу', note: 'Похоже на заметку' }

/** Как открыть: с выбранным типом (ярлык на иконке) и готовым текстом («Поделиться» из другого приложения). */
/** select — текст-пример выделен: набор заменяет его, Enter сохраняет как есть («Первые шаги»). */
export type QuickAddStart = { kind?: QuickKind; text?: string; select?: boolean }

export function QuickAddSheet({ open, onClose, start }: { open: boolean; onClose: () => void; start?: QuickAddStart }) {
  return (
    <Sheet open={open} onClose={onClose} title="Добавить">
      {open && <QuickAdd onDone={onClose} start={start} />}
    </Sheet>
  )
}

function QuickAdd({ onDone, start }: { onDone: () => void; start?: QuickAddStart }) {
  const navigate = useNavigate()
  const { main_currency } = useMoneySettings()
  const fx = useFx()
  const catsRaw = useObjects<Category>('category')
  const projRaw = useObjects<Project>('project')
  const accRaw = useObjects<Account>('account')
  const hintsRaw = useObjects<ParseHint>('parse_hint')
  // Быстрый ввод пишет в личное: категории и счета групп сюда не входят (у группы свои «Продукты»).
  const categories = useMemo(() => [...(catsRaw ?? [])].filter((c) => !c.archived && !c._space).sort((a, b) => a.order - b.order), [catsRaw])
  const projects = useMemo(() => (projRaw ?? []).filter((p) => !p.archived), [projRaw])
  const accounts = useMemo(() => (accRaw ?? []).filter((a) => !a.archived && !a._space).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [accRaw])
  const hints = useMemo(() => hintsRaw ?? [], [hintsRaw])
  const [text, setText] = useState(start?.text ?? '')
  const [kindPick, setKindPick] = useState<QuickKind | null>(start?.kind ?? null)
  const [catPick, setCatPick] = useState<string | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const today = todayIso()
  const [openedAt] = useState(() => Date.now())
  const [example] = useState(start?.select ? start.text : undefined)

  useEffect(() => {
    const t = setTimeout(() => {
      input.current?.focus()
      // Пример выделяется, только если его ещё не начали править.
      if (example && input.current?.value === example) input.current.select()
    }, 60)
    return () => clearTimeout(t)
  }, [example])

  const parsed = useMemo(
    () => parseQuick(text, { today, mainCurrency: main_currency, categories, projects, hints, now: openedAt }),
    [text, today, main_currency, categories, projects, hints, openedAt],
  )
  const kind = kindPick ?? parsed.kind
  const money = kind === 'expense' || kind === 'income'
  const catKind = kind === 'income' ? 'income' : 'expense'
  const catList = categories.filter((c) => c.kind === catKind)
  const parsedCat = categories.find((c) => c.id === parsed.category_id && c.kind === catKind)?.id
  const categoryId = catPick && catList.some((c) => c.id === catPick) ? catPick : parsedCat
  const showCategory = money || (kind === 'task' && !!parsed.amount)
  const currency = parsed.currency ?? main_currency
  // Счёт в валюте суммы; нет такого — счёт в основной валюте с пересчётом по курсу (12 $ → 960 ₽).
  const sameCur = accounts.find((a) => a.currency === currency)
  const viaRate = sameCur ? null : rateOf(currency, main_currency, fx)
  const account = sameCur ?? (viaRate ? accounts.find((a) => a.currency === main_currency) : undefined)
  const bookAmount = parsed.amount && account && !sameCur && viaRate ? convertMinor(parsed.amount, currency, main_currency, viaRate) : parsed.amount
  const project = projects.find((p) => p.id === parsed.project_id)

  let problem = ''
  if (!text.trim()) problem = ' '
  else if (money && !parsed.amount) problem = 'Нужна сумма — например, «кофе 250».'
  else if (money && !account) problem = sameCur || viaRate ? `Нет счёта в ${main_currency} — добавьте его в «Деньгах».` : `Нет счёта в ${currency} и курса к ${main_currency} — добавьте счёт в «Деньгах».`
  else if (kind !== 'note' && !parsed.title) problem = 'Как это назвать?'

  const submit = async () => {
    if (problem) return
    const now = Date.now()
    const final = { kind, category_id: showCategory ? categoryId : undefined }
    for (const h of learn(parsed, final, hints, now)) {
      const { id, ...rest } = h
      void save('parse_hint', id, { ...rest, deleted: false })
    }
    const fallbackCat = catList.find((c) => c.name === 'Другое')?.id
    if (money) {
      const id = newId()
      await save('txn', id, {
        kind,
        amount: bookAmount,
        currency: account!.currency,
        account_id: account!.id,
        category_id: categoryId ?? fallbackCat ?? null,
        date: parsed.due_date && parsed.due_date <= today ? parsed.due_date : today,
        comment: sameCur ? parsed.title : `${parsed.title} (${formatMoney(parsed.amount!, currency)})`,
        tags: parsed.tags,
        ...rateFields(account!.currency, main_currency, fx),
      })
      const note = await budgetNotice(id)
      toast(`Записан ${kind === 'expense' ? 'расход' : 'доход'} ${formatMoney(bookAmount!, account!.currency)}${note ? ` · ${note}` : ''}`, { action: { label: 'Отменить', onClick: () => void removeObj(id) } })
    } else if (kind === 'task') {
      const id = newId()
      const pay = !!parsed.amount
      await save('task', id, {
        title: parsed.title,
        note_md: '',
        due_date: parsed.due_date ?? null,
        due_time: parsed.due_time ?? null,
        priority: parsed.priority,
        project_id: parsed.project_id ?? null,
        tags: parsed.tags,
        recurrence: parsed.recurrence ?? null,
        end: parsed.recurrence ? { mode: 'never' } : null,
        // Сумма платежа — в своей валюте (10 $), даже если списываться будет с рублёвого счёта:
        // пересчёт — по курсу на день оплаты (tasks/actions.ts).
        amount: pay ? parsed.amount : null,
        currency: pay ? currency : null,
        account_id: pay ? (account?.id ?? null) : null,
        category_id: pay ? (categoryId ?? null) : null,
        paid: 0,
      })
      toast(parsed.due_date ? `Задача на ${dueLabel(parsed.due_date, today)}` : 'Задача во «Входящих»', { action: { label: 'Отменить', onClick: () => void removeObj(id) } })
    } else {
      const raw = text.trim()
      const multi = raw.includes('\n')
      const tagsLine = parsed.tags.map((t) => `#${t}`).join(' ')
      // Одна длинная строка — это текст, а не название; короткая фраза — название.
      const fields = multi ? { title: parsed.title, text: parsed.body ?? '' } : raw.length > 60 ? { title: '', text: raw } : { title: parsed.title || raw, text: tagsLine }
      const id = await createNote(fields)
      toast('Заметка создана', { action: { label: 'Открыть', onClick: () => navigate(`/notes/${id}`) } })
    }
    onDone()
  }

  const facts: { icon: React.ReactNode; text: string }[] = []
  if (kind !== 'note') {
    if (parsed.due_date) facts.push({ icon: <CalendarDays size={14} aria-hidden />, text: dueLabel(parsed.due_date, today) })
    if (parsed.due_time) facts.push({ icon: <Clock size={14} aria-hidden />, text: parsed.due_time })
    if (parsed.recurrence && kind === 'task') facts.push({ icon: <Repeat size={14} aria-hidden />, text: describeRecurrence(parsed.recurrence) })
    if (parsed.priority < 4 && kind === 'task') facts.push({ icon: <Flag size={14} aria-hidden />, text: `приоритет ${parsed.priority}` })
    if (project && kind === 'task') facts.push({ icon: <FolderOpen size={14} aria-hidden />, text: project.name })
    for (const t of parsed.tags) facts.push({ icon: <Hash size={14} aria-hidden />, text: t })
  }

  return (
    <form
      className="quick"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <label className="field">
        <span className="visually-hidden">Что записать</span>
        <textarea
          ref={input}
          rows={kind === 'note' ? 4 : 2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter — сохранить; в заметке Enter — новая строка (сохранить — Ctrl/⌘+Enter).
            if (e.key === 'Enter' && !e.shiftKey && (kind !== 'note' || e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void submit()
            }
          }}
          placeholder="кофе 250 · завтра в 9 позвонить врачу · мысль…"
          enterKeyHint={kind === 'note' ? 'enter' : 'done'}
          autoCapitalize="sentences"
        />
      </label>

      <div className="seg quick-kinds" role="radiogroup" aria-label="Тип записи">
        {KINDS.map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKindPick(k === parsed.kind ? null : k)}>
            {label}
          </button>
        ))}
      </div>

      {text.trim() && (
        <div className={`quick-card k-${kind}`} aria-live="polite">
          <div className="quick-look">
            <Sparkles size={14} aria-hidden />
            {kindPick && kindPick !== parsed.kind ? 'Вы выбрали' : LOOKS[kind]}
            {!kindPick && parsed.kindFrom === 'learned' && <span className="faint"> · по вашим исправлениям</span>}
          </div>
          <div className="quick-main">
            <span className="quick-title ellipsis">{kind === 'note' ? parsed.title || text.trim().split('\n')[0] : parsed.title || '—'}</span>
            {parsed.amount && kind !== 'note' ? <span className={`num strong amount-${kind}`}>{(kind === 'income' ? '+' : '') + formatMoney(parsed.amount, currency)}</span> : null}
            {money && bookAmount && account && !sameCur ? <span className="faint num small">≈ {formatMoney(bookAmount, account.currency)}</span> : null}
          </div>
          {facts.length > 0 && (
            <div className="quick-facts">
              {facts.map((f, i) => (
                <span key={i} className="quick-fact">
                  {f.icon}
                  {f.text}
                </span>
              ))}
            </div>
          )}
          {showCategory && (
            <label className="quick-cat">
              <span className="field-label">Категория</span>
              <select aria-label="Категория" value={categoryId ?? ''} onChange={(e) => setCatPick(e.target.value || null)}>
                <option value="">{money ? 'Без категории (Другое)' : 'Без категории'}</option>
                {catList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {problem.trim() && <p className="muted small quick-problem">{problem}</p>}
      <button className="btn btn-primary btn-block" disabled={!!problem}>
        {kind === 'expense' ? 'Записать расход' : kind === 'income' ? 'Записать доход' : kind === 'task' ? 'Добавить задачу' : 'Создать заметку'}
      </button>
    </form>
  )
}
