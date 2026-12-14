// «Импорт»: откуда (Todoist, Evernote, операции из CSV) → файл → что перенесётся (для CSV — какой столбец
// что значит, с примером) → «Перенести» с ходом → итог: сколько перенесено, сколько уже было, «Отменить импорт».
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, CircleCheck, FileUp, NotebookPen, RotateCcw, Wallet } from 'lucide-react'

import { Spinner } from '../components/fields'
import { formatSize } from '../attachments/model'
import { formatMoney } from '../money/currency'
import { useMoneySettings } from '../money/model'
import { type Account, type Category, todayIso } from '../money/stats'
import { useObjects } from '../store'
import { toast } from '../toast'
import { type ImportPlan, type ImportResult, applyImport, undoImport } from './apply'
import { type DateOrder, FIELD_LABELS, type Mapping, type MoneyField, buildTxns, guessDateOrder, guessMapping } from './money'
import { type Table, readEvernote, readTable, readTodoist } from './read'

type Source = 'todoist' | 'evernote' | 'money'

function plural(n: number, [one, few, many]: [string, string, string]): string {
  const m10 = n % 10
  const m100 = n % 100
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
  return `${n.toLocaleString('ru-RU')} ${w}`
}
const TASKS: [string, string, string] = ['задача', 'задачи', 'задач']
const NOTES: [string, string, string] = ['заметка', 'заметки', 'заметок']
const TXNS: [string, string, string] = ['операция', 'операции', 'операций']
// Винительный падеж — для кнопки «Перенести …».
const TASKS_ACC: [string, string, string] = ['задачу', 'задачи', 'задач']
const NOTES_ACC: [string, string, string] = ['заметку', 'заметки', 'заметок']
const TXNS_ACC: [string, string, string] = ['операцию', 'операции', 'операций']
const WHAT: Record<Source, [string, string, string]> = { todoist: TASKS, evernote: NOTES, money: TXNS }
const OPEN: Record<Source, [string, string]> = { todoist: ['/tasks', 'Открыть задачи'], evernote: ['/notes', 'Открыть заметки'], money: ['/money', 'Открыть деньги'] }

const SOURCES: { id: Source; title: string; sub: string; icon: typeof CircleCheck; accept: string; multiple: boolean; how: string }[] = [
  {
    id: 'todoist',
    title: 'Задачи из Todoist',
    sub: 'Резервная копия (ZIP) или CSV проекта',
    icon: CircleCheck,
    accept: '.zip,.csv,application/zip,text/csv',
    multiple: true,
    how: 'В Todoist: Настройки → Резервные копии → скачать последнюю (ZIP). Или в меню проекта «Экспорт как CSV». Проекты, подзадачи, приоритеты, сроки с повторами, метки и комментарии перенесутся; выполненные задачи Todoist не выгружает.',
  },
  {
    id: 'evernote',
    title: 'Заметки из Evernote',
    sub: 'Файлы .enex',
    icon: NotebookPen,
    accept: '.enex',
    multiple: true,
    how: 'В Evernote: правый клик по блокноту → «Экспортировать блокнот…» → формат ENEX. Каждый файл станет блокнотом с тем же названием: текст, чек-листы, таблицы, картинки и файлы, теги.',
  },
  {
    id: 'money',
    title: 'Операции из CSV',
    sub: 'Monefy, банк, таблица',
    icon: Wallet,
    accept: '.csv,.txt,text/csv',
    multiple: false,
    how: 'В Monefy: меню → Настройки → Экспорт в файл (CSV). Подойдёт и выписка банка в CSV или таблица, сохранённая как CSV: дальше покажем, какой столбец что значит, — поправьте, если угадали не так.',
  },
]

type Review =
  | { source: 'todoist'; plan: Extract<ImportPlan, { source: 'todoist' }> }
  | { source: 'evernote'; plan: Extract<ImportPlan, { source: 'evernote' }> }
  | { source: 'money'; table: Table; fileName: string }

export function ImportPage() {
  const navigate = useNavigate()
  const [source, setSource] = useState<Source | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<(ImportResult & { source: Source; undone?: boolean }) | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const meta = SOURCES.find((s) => s.id === source)

  const reset = () => {
    setSource(null)
    setReview(null)
    setResult(null)
    setError(null)
  }

  const pick = async (files: File[]) => {
    if (!source || !files.length) return
    setError(null)
    setBusy('Читаем файл…')
    try {
      if (source === 'todoist') setReview({ source, plan: { source, projects: await readTodoist(files, todayIso()) } })
      else if (source === 'evernote') setReview({ source, plan: { source, notebooks: await readEvernote(files) } })
      else setReview({ source, table: await readTable(files[0]), fileName: files[0].name })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не получилось прочитать файл.')
    }
    setBusy(null)
  }

  const run = async (plan: ImportPlan) => {
    if (!source) return
    setError(null)
    setBusy('Переносим…')
    try {
      const r = await applyImport(plan, (d, t) => setBusy(`Перенесено ${d} из ${t}`))
      setResult({ ...r, source })
      setReview(null)
    } catch {
      setError('Перенос прервался. То, что успело перенестись, осталось; запустите ещё раз — повторов не будет.')
    }
    setBusy(null)
  }

  const undo = async () => {
    if (!result) return
    setBusy('Отменяем…')
    const n = await undoImport(result.batch)
    setBusy(null)
    setResult({ ...result, undone: true })
    toast(`Импорт отменён: ${plural(n, WHAT[result.source])} в корзине`)
  }

  return (
    <div className="page import-page">
      <header className="page-head">
        <Link to="/settings" className="icon-btn" aria-label="Назад">
          <ArrowLeft size={20} />
        </Link>
        <div className="grow">
          <h1>Импорт</h1>
          <div className="page-sub">Перенос из Todoist, Evernote, Monefy и банков</div>
        </div>
      </header>

      {result ? (
        <div className="card stack import-done">
          <h2>{result.undone ? 'Импорт отменён' : result.created ? `Перенесено: ${plural(result.created, WHAT[result.source])}` : 'Нового нет'}</h2>
          {!result.undone && result.skipped > 0 && <p className="muted">{plural(result.skipped, WHAT[result.source])} уже были перенесены раньше — пропущены.</p>}
          {!result.undone && result.containers.length > 0 && <p className="muted">Создано: {result.containers.map((c) => c.split(':').slice(1).join(':')).join(', ')}.</p>}
          {result.undone && <p className="muted">Перенесённое — в корзине, созданные проекты, блокноты, категории и счета удалены.</p>}
          {!result.undone && (
            <button className="btn btn-primary btn-block" onClick={() => navigate(OPEN[result.source][0])}>
              {OPEN[result.source][1]}
            </button>
          )}
          <div className="row-btns">
            <button className="btn btn-block" onClick={reset}>
              Импортировать ещё
            </button>
            {!result.undone && result.created > 0 && (
              <button className="btn btn-block" disabled={!!busy} onClick={() => void undo()}>
                <RotateCcw size={16} aria-hidden /> Отменить импорт
              </button>
            )}
          </div>
        </div>
      ) : !meta ? (
        <div className="card">
          {SOURCES.map((s) => (
            <button key={s.id} className="row" onClick={() => setSource(s.id)}>
              <s.icon size={20} className="row-icon" aria-hidden />
              <div className="grow">
                <div>{s.title}</div>
                <div className="sub">{s.sub}</div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="stack">
          <div className="card stack">
            <div className="row-inline import-head">
              <meta.icon size={20} className="row-icon" aria-hidden />
              <h2 className="grow">{meta.title}</h2>
              <button className="link-btn" onClick={reset}>
                Другой источник
              </button>
            </div>
            {!review && <p className="muted">{meta.how}</p>}
            <input
              ref={fileRef}
              type="file"
              accept={meta.accept}
              multiple={meta.multiple}
              hidden
              aria-hidden
              tabIndex={-1}
              data-testid="import-file"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                e.target.value = ''
                void pick(files)
              }}
            />
            <button className={`btn btn-block${review ? '' : ' btn-primary'}`} disabled={!!busy} onClick={() => fileRef.current?.click()}>
              <FileUp size={18} aria-hidden /> {review ? 'Выбрать другой файл' : meta.multiple ? 'Выбрать файлы' : 'Выбрать файл'}
            </button>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {review?.source === 'todoist' && <TodoistReview plan={review.plan} busy={busy} onRun={run} />}
          {review?.source === 'evernote' && <EvernoteReview plan={review.plan} busy={busy} onRun={run} />}
          {review?.source === 'money' && <MoneyReview key={review.fileName} table={review.table} busy={busy} onRun={run} />}
          {busy && !review && (
            <p className="muted import-busy">
              <Spinner /> {busy}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function RunButton({ busy, label, onClick, disabled }: { busy: string | null; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="btn btn-primary btn-block" disabled={!!busy || disabled} aria-busy={!!busy} onClick={onClick}>
      {busy ? (
        <>
          <Spinner /> {busy}
        </>
      ) : (
        label
      )}
    </button>
  )
}

function TodoistReview({ plan, busy, onRun }: { plan: Extract<ImportPlan, { source: 'todoist' }>; busy: string | null; onRun: (p: ImportPlan) => void }) {
  const total = plan.projects.reduce((n, p) => n + p.tasks.length, 0)
  const unparsed = plan.projects.reduce((n, p) => n + p.unparsedDates, 0)
  if (!total) return <p className="form-error">В файле нет задач.</p>
  return (
    <div className="card stack import-review">
      <ul className="import-list" aria-label="Что перенесётся">
        {plan.projects.map((p) => (
          <li key={p.name}>
            <span className="grow">{p.inbox ? 'Входящие' : p.name}</span>
            <span className="num muted">{plural(p.tasks.length, TASKS)}</span>
          </li>
        ))}
      </ul>
      {unparsed > 0 && <p className="sub">Сроков, которые не удалось разобрать: {unparsed}. Они сохранятся текстом в описании задачи — поставьте срок вручную.</p>}
      <RunButton busy={busy} label={`Перенести ${plural(total, TASKS_ACC)}`} onClick={() => onRun(plan)} />
    </div>
  )
}

function EvernoteReview({ plan, busy, onRun }: { plan: Extract<ImportPlan, { source: 'evernote' }>; busy: string | null; onRun: (p: ImportPlan) => void }) {
  const notes = plan.notebooks.flatMap((b) => b.notes)
  const files = notes.flatMap((n) => n.resources)
  const size = files.reduce((n, r) => n + r.data.length, 0)
  if (!notes.length) return <p className="form-error">В файле нет заметок.</p>
  return (
    <div className="card stack import-review">
      <ul className="import-list" aria-label="Что перенесётся">
        {plan.notebooks.map((b) => (
          <li key={b.name}>
            <span className="grow">{b.name}</span>
            <span className="num muted">{plural(b.notes.length, NOTES)}</span>
          </li>
        ))}
      </ul>
      {files.length > 0 && (
        <p className="sub">
          Вложений: {files.length}, <span className="num">{formatSize(size)}</span> — загрузятся на сервер зашифрованными, это может занять время.
        </p>
      )}
      <RunButton busy={busy} label={`Перенести ${plural(notes.length, NOTES_ACC)}`} onClick={() => onRun(plan)} />
    </div>
  )
}

const FIELDS: MoneyField[] = ['date', 'amount', 'category', 'account', 'currency', 'comment', 'kind']
const ORDERS: [DateOrder, string][] = [
  ['dmy', 'дд.мм.гггг'],
  ['mdy', 'мм/дд/гггг'],
  ['ymd', 'гггг-мм-дд'],
]

function MoneyReview({ table, busy, onRun }: { table: Table; busy: string | null; onRun: (p: ImportPlan) => void }) {
  const settings = useMoneySettings()
  // Импорт — в личное: счета и категории групп не предлагаются.
  const accounts = (useObjects<Account>('account') ?? []).filter((a) => !a._space)
  const cats = (useObjects<Category>('category') ?? []).filter((c) => !c._space)
  const [map, setMap] = useState<Mapping>(() => guessMapping(table.header))
  const [order, setOrder] = useState<DateOrder>(() => {
    const m = guessMapping(table.header)
    return guessDateOrder(m.date === undefined ? [] : table.rows.slice(0, 200).map((r) => r[m.date!] ?? ''))
  })
  const [allExpenses, setAllExpenses] = useState(false)
  const defaultAccount = accounts.find((a) => !a.archived)?.name ?? 'Наличные'
  const ready = map.date !== undefined && map.amount !== undefined
  const { txns, problems } = ready
    ? buildTxns(table.rows, map, { dateOrder: order, allExpenses, defaultCurrency: settings.main_currency, defaultAccount })
    : { txns: [], problems: [] }
  const has = (names: string[], n: string) => names.some((x) => x.trim().toLowerCase() === n.trim().toLowerCase())
  const newCats = [...new Set(txns.map((t) => `${t.kind}:${t.category || 'Другое'}`))].filter((k) => {
    const [kind, name] = [k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1)]
    return !has(
      cats.filter((c) => c.kind === kind).map((c) => c.name),
      name,
    )
  })
  const newAccounts = [...new Set(txns.map((t) => t.account))].filter((a) => !has(accounts.map((x) => x.name), a))
  const sample = table.rows[0] ?? []

  return (
    <div className="card stack import-review">
      <h3 className="sub strong">Какой столбец что значит</h3>
      <div className="import-map">
        {FIELDS.map((f) => (
          <label key={f} className="import-map-row">
            <span className="grow">
              {FIELD_LABELS[f]}
              {(f === 'date' || f === 'amount') && <span className="faint"> *</span>}
            </span>
            <select
              className="inline-select"
              aria-label={FIELD_LABELS[f]}
              value={map[f] ?? ''}
              onChange={(e) => setMap({ ...map, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}
            >
              <option value="">—</option>
              {table.header.map((h, i) => (
                <option key={i} value={i}>
                  {h || `Столбец ${i + 1}`}
                  {sample[i] ? ` · ${sample[i].slice(0, 24)}` : ''}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="import-map-row">
          <span className="grow">Запись даты</span>
          <select className="inline-select" aria-label="Запись даты" value={order} onChange={(e) => setOrder(e.target.value as DateOrder)}>
            {ORDERS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={allExpenses} onChange={(e) => setAllExpenses(e.target.checked)} />
        <span>
          Все суммы — расходы
          <span className="import-hint">Без отметки: минус — расход, плюс — доход</span>
        </span>
      </label>

      {!ready && <p className="form-error">Укажите столбцы с датой и суммой.</p>}
      {ready && txns.length > 0 && (
        <>
          <h3 className="sub strong">Пример</h3>
          <ul className="import-list import-sample" aria-label="Пример операций">
            {txns.slice(0, 5).map((t) => (
              <li key={t.key}>
                <span className="num faint">{new Date(`${t.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: '2-digit' })}</span>
                <span className="grow ellipsis">
                  {t.category || 'Другое'}
                  {t.comment && <span className="faint"> · {t.comment}</span>}
                </span>
                <span className={`num strong ${t.kind === 'income' ? 'amount-income' : ''}`}>
                  {t.kind === 'income' ? '+' : '−'}
                  {formatMoney(t.amount, t.currency)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {problems.length > 0 && (
        <p className="sub">
          Не перенесутся строки ({problems.length}): {problems
            .slice(0, 3)
            .map((p) => `${p.line} — ${p.reason}`)
            .join('; ')}
          {problems.length > 3 ? '…' : ''}
        </p>
      )}
      {newAccounts.length > 0 && <p className="sub">Новые счета: {newAccounts.join(', ')} — с нулевым начальным остатком.</p>}
      {newCats.length > 0 && (
        <p className="sub">
          Новые категории:{' '}
          {newCats
            .slice(0, 12)
            .map((k) => k.slice(k.indexOf(':') + 1))
            .join(', ')}
          {newCats.length > 12 ? ` и ещё ${newCats.length - 12}` : ''}.
        </p>
      )}
      <RunButton busy={busy} disabled={!txns.length} label={txns.length ? `Перенести ${plural(txns.length, TXNS_ACC)}` : 'Нечего переносить'} onClick={() => onRun({ source: 'money', txns })} />
    </div>
  )
}
