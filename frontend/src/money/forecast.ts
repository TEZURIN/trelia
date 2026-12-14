// Прогноз на следующий месяц (SPEC.md 2.3.4). Точное и примерное — раздельно:
//  • обязательные — платежи-расходы из задач на следующий месяц (повторы, окончание, курс);
//  • доход — платежи-поступления из задач (зарплата повтором);
//  • обычные траты — медиана полных прошлых месяцев по категориям (от двух месяцев истории), без операций,
//    записанных платежами, и без категорий платежей — они уже в обязательных;
//  • нерегулярный доход — медиана помесячных сумм (от трёх месяцев истории).
// Медиана, а не среднее: разовая покупка не раздувает прогноз.
import { type DuePayment, type Task, paymentsInRange } from '../tasks/lists'
import { addDays } from '../tasks/recur'
import { type FxRates, toMain } from './fx'
import { type Txn, periodRange, shiftPeriod } from './stats'

/** Сколько полных месяцев учёта нужно для обычных трат и для нерегулярного дохода. */
export const MONTHS_FOR_TYPICAL = 2
export const MONTHS_FOR_IRREGULAR = 3

export type CatEstimate = { category_id: string; sum: number; months: number[] }
export type Forecast = {
  month: { from: string; to: string }
  /** Полных месяцев учёта перед текущим (не больше трёх) и они сами, YYYY-MM, от старого к новому. */
  history: number
  months: string[]
  expenses: DuePayment[]
  expenseSum: number
  income: DuePayment[]
  incomeSum: number
  typical: { sum: number; cats: CatEstimate[] } | null
  irregular: { sum: number; months: number[] } | null
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2)
}

/** Полные месяцы перед текущим: учёт начат не позже первой недели месяца. До трёх, подряд от прошлого. */
function fullMonths(txns: Txn[], today: string): { from: string; to: string }[] {
  if (!txns.length) return []
  const first = txns.reduce((m, t) => (t.date < m ? t.date : m), txns[0].date)
  const out: { from: string; to: string }[] = []
  for (let i = 1; i <= 3; i++) {
    const p = periodRange('month', shiftPeriod('month', today, -i))
    if (first > addDays(p.from, 6)) break
    out.unshift({ from: p.from, to: p.to })
  }
  return out
}

export function forecast({ tasks, txns, today, main, fx }: { tasks: Task[]; txns: Txn[]; today: string; main: string; fx?: FxRates | null }): Forecast {
  const next = periodRange('month', shiftPeriod('month', today, 1))
  const month = { from: next.from, to: next.to }
  const expenses = paymentsInRange(tasks, month.from, month.to, main, today, fx, 'expense')
  const income = paymentsInRange(tasks, month.from, month.to, main, today, fx, 'income')
  const total = (ps: DuePayment[]) => ps.reduce((n, p) => n + p.amount, 0)

  const months = fullMonths(txns, today)
  const history = months.length
  const value = (t: Txn) => toMain(t, main, fx)
  // Категории действующих платежей: траты по ним уже в обязательных (или доход — в точном).
  const payCats = (kind: 'expense' | 'income') =>
    new Set(tasks.filter((t) => t.amount && !t.done_at && (t.pay_kind ?? 'expense') === kind && t.category_id).map((t) => t.category_id!))

  /** Помесячные суммы по категориям (операции не платежами и не в категориях платежей). */
  const byCategory = (kind: 'expense' | 'income') => {
    const skip = payCats(kind)
    const sums = new Map<string, number[]>()
    months.forEach((m, i) => {
      for (const t of txns) {
        if (t.kind !== kind || t.task_id || t.date < m.from || t.date > m.to || skip.has(t.category_id ?? '')) continue
        const v = value(t)
        if (v === null) continue
        const k = t.category_id ?? ''
        if (!sums.has(k)) sums.set(k, months.map(() => 0))
        sums.get(k)![i] += v
      }
    })
    return sums
  }

  let typical: Forecast['typical'] = null
  if (history >= MONTHS_FOR_TYPICAL) {
    const cats = [...byCategory('expense')]
      .map(([category_id, ms]) => ({ category_id, sum: median(ms), months: ms }))
      .filter((c) => c.sum > 0)
      .sort((a, b) => b.sum - a.sum)
    typical = { sum: cats.reduce((n, c) => n + c.sum, 0), cats }
  }

  let irregular: Forecast['irregular'] = null
  if (history >= MONTHS_FOR_IRREGULAR) {
    const per = months.map(() => 0)
    for (const ms of byCategory('income').values()) ms.forEach((v, i) => (per[i] += v))
    const sum = median(per)
    if (sum > 0) irregular = { sum, months: per }
  }

  return {
    month,
    history,
    months: months.map((m) => m.from.slice(0, 7)),
    expenses,
    expenseSum: total(expenses),
    income,
    incomeSum: total(income),
    typical,
    irregular,
  }
}
