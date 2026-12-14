// Календарь трат (вариант А, docs/mockups/spend-calendar.html): месяц сеткой, у дня — сумма расходов и ступень
// тепловой шкалы 1–5, справа — итог недели, в днях — метки платежей из «К оплате». Чистые функции.
import type { DuePayment } from '../tasks/lists'
import { currencyDigits } from './currency'
import { type Txn, periodRange, shiftPeriod } from './stats'

export type CalDay = {
  date: string
  day: number
  /** Расходы дня в основной валюте (без операций, у которых нет курса). */
  spent: number
  /** 0 — трат нет, 1–5 — ступень шкалы. */
  level: number
  /** Будущий день: суммы нет, только платежи. */
  future: boolean
  /** День раньше первой записанной траты: «0» и «без трат» не показываем. */
  before: boolean
  payments: DuePayment[]
}
/** Неделя — 7 клеток с понедельника; null — клетка вне месяца. */
export type CalWeek = { days: (CalDay | null)[]; spent: number }
export type CalMonth = {
  from: string
  to: string
  label: string
  weeks: CalWeek[]
  spent: number
  /** Средние траты в день: за прошедшие дни месяца (сегодня входит). */
  perDay: number
  /** Дней без трат среди прошедших (сегодня не считается — день ещё не кончился) и не раньше первой траты. */
  zeroDays: number
  zeroOf: number
  /** Границы ступеней: день > bins[i] — ступень выше. */
  bins: number[]
}

const addDays = (d: string, n: number) => {
  const t = new Date(`${d}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** Расходы по дням (основная валюта) за [from, to]. */
export function dailySpent(txns: Txn[], from: string, to: string, value: (t: Txn) => number | null): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of txns) {
    if (t.kind !== 'expense' || t.date < from || t.date > to) continue
    const v = value(t)
    if (v === null) continue
    m.set(t.date, (m.get(t.date) ?? 0) + v)
  }
  return m
}

/**
 * Границы пяти ступеней — квинтили дней с тратами. Берём три месяца (показанный и два до него), чтобы шкала
 * не прыгала: в начале месяца единственная трата иначе всегда была бы «светлой».
 */
export function levelBins(values: number[]): number[] {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b)
  if (!v.length) return []
  const q = (p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))]
  return [q(0.2), q(0.4), q(0.6), q(0.8)]
}

export const levelOf = (v: number, bins: number[]) => (v <= 0 ? 0 : 1 + bins.filter((b) => v > b).length)

export function calendarMonth(opts: {
  anchor: string
  today: string
  txns: Txn[]
  value: (t: Txn) => number | null
  payments: DuePayment[]
}): CalMonth {
  const { anchor, today, txns, value, payments } = opts
  const p = periodRange('month', anchor)
  const scaleFrom = shiftPeriod('month', p.from, -2)
  const daily = dailySpent(txns, scaleFrom, p.to, value)
  const bins = levelBins([...daily.values()])
  const first = txns.reduce<string | null>((m, t) => (t.kind === 'expense' && (!m || t.date < m) ? t.date : m), null)
  const pays = new Map<string, DuePayment[]>()
  for (const x of payments) if (x.date >= p.from && x.date <= p.to) pays.set(x.date, [...(pays.get(x.date) ?? []), x])

  const weeks: CalWeek[] = []
  let week: CalWeek = { days: [], spent: 0 }
  const lead = (new Date(`${p.from}T12:00:00Z`).getUTCDay() + 6) % 7
  for (let i = 0; i < lead; i++) week.days.push(null)
  let spent = 0
  let past = 0
  let zeroDays = 0
  let zeroOf = 0
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) {
    const future = d > today
    const before = !first || d < first
    const s = future ? 0 : (daily.get(d) ?? 0)
    if (!future) {
      spent += s
      past++
      if (d < today && !before) {
        zeroOf++
        if (!s) zeroDays++
      }
    }
    week.spent += s
    week.days.push({ date: d, day: Number(d.slice(8)), spent: s, level: levelOf(s, bins), future, before, payments: pays.get(d) ?? [] })
    if (week.days.length === 7) {
      weeks.push(week)
      week = { days: [], spent: 0 }
    }
  }
  if (week.days.length) {
    while (week.days.length < 7) week.days.push(null)
    weeks.push(week)
  }
  return { from: p.from, to: p.to, label: p.label, weeks, spent, perDay: past ? Math.round(spent / past) : 0, zeroDays, zeroOf, bins }
}

/** Коротко для клетки: 640 · 1,2к · 12к · 1,3м (в целых единицах валюты). */
export function shortAmount(minor: number, code: string): string {
  const n = Math.round(minor / 10 ** currencyDigits(code))
  const one = (x: number) => x.toFixed(1).replace('.', ',').replace(/,0$/, '')
  if (n >= 1_000_000) return `${one(n / 1_000_000)}м`
  if (n >= 10_000) return `${Math.round(n / 1000)}к`
  if (n >= 1000) return `${one(n / 1000)}к`
  return String(n)
}
