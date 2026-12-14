// Бюджеты на месяц (SPEC.md 2.3): карточка на «Деньгах» — «потрачено из» по категориям с лимитом и отметка
// «по плану на сегодня»; лист — задать лимиты всем категориям расходов сразу. Состояние — не только цветом:
// «осталось» / «сверх» словами и значок у превышения.
import { useState } from 'react'
import { AlertTriangle, ChevronRight, Target } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { save } from '../store'
import { toast } from '../toast'
import { type BudgetRow, monthPace } from './budgets'
import { parseTyped } from './calc'
import { visibleCategories } from './categories'
import { CategoryIcon } from './CategoryIcon'
import { currencyDigits, currencySymbol, formatMoney, formatPlain } from './currency'
import { slotVar } from './palette'
import type { Category } from './stats'

const MONTH_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']
const SHOW = 4

function BudgetLine({ r, cur, pace }: { r: BudgetRow; cur: string; pace: number }) {
  const share = r.spent / r.budget
  const rest = r.budget - r.spent
  return (
    <div className={`bd-line bd-${r.state}`}>
      <span className="cat-ico xs" style={{ background: slotVar(r.category.color) }} aria-hidden>
        <CategoryIcon icon={r.category.icon} size={14} />
      </span>
      <div className="grow">
        <div className="row-top">
          <span className="ellipsis">{r.category.name}</span>
          <span className="num">
            <b>{formatPlain(r.spent, cur)}</b> <span className="faint">из {formatMoney(r.budget, cur)}</span>
          </span>
        </div>
        <div className="bd-bar" aria-hidden>
          <i style={{ width: `${Math.min(1, share) * 100}%` }} />
          <span className="bd-pace" style={{ left: `${pace * 100}%` }} />
        </div>
        <div className="bd-state sub num">
          {r.state === 'over' ? (
            <>
              <AlertTriangle size={13} aria-hidden /> сверх {formatMoney(-rest, cur)}
            </>
          ) : (
            <>
              осталось {formatMoney(rest, cur)}
              {r.state === 'warn' && ` · ${Math.floor(share * 100)}%`}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function BudgetCard({ rows, cur, today, month, onOpen }: { rows: BudgetRow[]; cur: string; today: string; month: { from: string; to: string }; onOpen: () => void }) {
  const monthIn = MONTH_IN[Number(today.slice(5, 7)) - 1]
  if (!rows.length)
    return (
      <button className="card bd-card bd-empty" onClick={onOpen}>
        <Target size={20} className="row-icon" aria-hidden />
        <div className="grow">
          <div>Бюджеты на месяц</div>
          <div className="sub">Лимит на кафе, продукты, развлечения — предупредим с 80%</div>
        </div>
        <ChevronRight size={18} className="faint" aria-hidden />
      </button>
    )
  const pace = monthPace(today, month)
  const spent = rows.reduce((n, r) => n + r.spent, 0)
  const budget = rows.reduce((n, r) => n + r.budget, 0)
  const over = rows.filter((r) => r.state === 'over').length
  return (
    <button
      className="card bd-card"
      onClick={onOpen}
      aria-label={`Бюджеты в ${monthIn}: потрачено ${formatMoney(spent, cur)} из ${formatMoney(budget, cur)}${over ? `, превышено: ${over}` : ''}. Изменить`}
    >
      <div className="fc-head">
        <span className="k">Бюджеты в {monthIn}</span>
        <span className="num sub">
          {formatPlain(spent, cur)} из {formatMoney(budget, cur)}
        </span>
      </div>
      {rows.slice(0, SHOW).map((r) => (
        <BudgetLine key={r.category.id} r={r} cur={cur} pace={pace} />
      ))}
      <div className="bd-foot sub">
        <span className="bd-pace-key" aria-hidden /> по плану на сегодня
        {rows.length > SHOW && <span className="bd-more"> · и ещё {rows.length - SHOW}</span>}
      </div>
    </button>
  )
}

/** Все категории расходов: лимит на месяц в основной валюте; пусто — без лимита. Подсказка — обычные траты. */
export function BudgetsSheet({
  open,
  onClose,
  categories,
  cur,
  spent,
  typical,
}: {
  open: boolean
  onClose: () => void
  categories: Category[]
  cur: string
  spent: Map<string, number>
  typical: Map<string, number>
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Бюджеты на месяц">
      {open && <BudgetsForm categories={categories} cur={cur} spent={spent} typical={typical} onDone={onClose} />}
    </Sheet>
  )
}

function BudgetsForm({ categories, cur, spent, typical, onDone }: { categories: Category[]; cur: string; spent: Map<string, number>; typical: Map<string, number>; onDone: () => void }) {
  const list = visibleCategories(categories, 'expense')
  const digits = currencyDigits(cur)
  const initial = (c: Category) => (c.budget && (c.budget_currency ?? cur) === cur ? formatPlain(c.budget, cur).replace(/\s/g, '') : '')
  const [values, setValues] = useState(() => new Map(list.map((c) => [c.id, initial(c)])))
  const [bad, setBad] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const changes: [Category, number | null][] = []
    for (const c of list) {
      const raw = (values.get(c.id) ?? '').replace(/\s/g, '')
      const v = raw ? parseTyped(raw, digits) : null
      if (raw && (v === null || v <= 0)) return setBad(c.id)
      if (raw === initial(c)) continue
      changes.push([c, v])
    }
    for (const [c, v] of changes) await save('category', c.id, { budget: v, budget_currency: v ? cur : null })
    toast(changes.length ? 'Бюджеты сохранены' : 'Без изменений')
    onDone()
  }

  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <p className="muted small">
        Лимит на календарный месяц, {currencySymbol(cur)}. Когда расходы категории дойдут до 80% и когда превысят лимит — скажем в уведомлении о записи.
      </p>
      <div className="card">
        {list.map((c) => {
          const s = spent.get(c.id) ?? 0
          const t = typical.get(c.id)
          return (
            <label key={c.id} className="row bd-edit">
              <span className="cat-ico sm" style={{ background: slotVar(c.color) }} aria-hidden>
                <CategoryIcon icon={c.icon} size={18} />
              </span>
              <div className="grow">
                <div className="ellipsis">{c.name}</div>
                <div className="sub num">
                  {s ? `в этом месяце ${formatMoney(s, cur)}` : 'в этом месяце пусто'}
                  {t ? ` · обычно ≈ ${formatMoney(t, cur)}` : ''}
                </div>
              </div>
              <input
                className={`bd-input num ${bad === c.id ? 'bad' : ''}`}
                inputMode="decimal"
                enterKeyHint="done"
                aria-label={`Бюджет: ${c.name}`}
                aria-invalid={bad === c.id || undefined}
                placeholder="—"
                value={values.get(c.id) ?? ''}
                onChange={(e) => {
                  setBad(null)
                  setValues((m) => new Map(m).set(c.id, e.target.value))
                }}
              />
            </label>
          )
        })}
      </div>
      <div className="bd-save">
        {bad && <p className="form-error">Лимит — число, например 15000.</p>}
        <button className="btn btn-primary btn-block">Сохранить</button>
      </div>
    </form>
  )
}
