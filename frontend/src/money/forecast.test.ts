import { describe, expect, it } from 'vitest'

import type { Task } from '../tasks/lists'
import { forecast } from './forecast'
import type { Txn } from './stats'

const task = (id: string, f: Partial<Task>): Task => ({ id, title: id, priority: 4, ...f })
let n = 0
const txn = (date: string, kind: Txn['kind'], amount: number, f: Partial<Txn> = {}): Txn => ({
  id: `t${++n}`,
  kind,
  amount,
  currency: 'RUB',
  account_id: 'card',
  date,
  ...f,
})

const TASKS = [
  task('rent', { due_date: '2027-01-05', amount: 3500000, currency: 'RUB', category_id: 'home', recurrence: { kind: 'monthly', day: 5 } }),
  task('host', { due_date: '2027-01-22', amount: 1200, currency: 'USD', category_id: 'net' }),
  task('salary', { due_date: '2026-12-25', amount: 6000000, currency: 'RUB', category_id: 'job', pay_kind: 'income', recurrence: { kind: 'monthly', day: 25 } }),
  task('call', { due_date: '2027-01-10' }), // не платёж
]
const FX = { date: '2026-12-20', base: 'USD' as const, rates: { USD: 1, RUB: 80 }, sources: [] }

// Три полных месяца трат: сентябрь, октябрь, ноябрь (учёт начат 1 сентября).
const HISTORY: Txn[] = [
  txn('2026-09-01', 'expense', 2310000, { category_id: 'food' }),
  txn('2026-10-03', 'expense', 2430000, { category_id: 'food' }),
  txn('2026-11-04', 'expense', 2000000, { category_id: 'food' }),
  txn('2026-11-20', 'expense', 690000, { category_id: 'food' }), // ноябрь всего 26 900
  txn('2026-10-15', 'expense', 340000, { category_id: 'health' }),
  txn('2026-09-05', 'expense', 3500000, { category_id: 'home', task_id: 'rent' }), // записан платежом — уже в обязательных
  txn('2026-10-06', 'expense', 990000, { category_id: 'home' }), // категория платежа — не считается дважды
  txn('2026-11-10', 'transfer', 500000, { to_account_id: 'cash' }),
  txn('2026-09-25', 'income', 6000000, { category_id: 'job', task_id: 'salary' }),
  txn('2026-09-12', 'income', 1500000, { category_id: 'side' }),
  txn('2026-10-14', 'income', 900000, { category_id: 'side' }),
  txn('2026-11-16', 'income', 2000000, { category_id: 'side' }),
  txn('2026-12-03', 'expense', 9900000, { category_id: 'food' }), // текущий месяц не входит
]

describe('прогноз на следующий месяц', () => {
  it('обязательные — точно: платежи-расходы следующего месяца по курсу; доход — платежи-доходы', () => {
    const f = forecast({ tasks: TASKS, txns: HISTORY, today: '2026-12-21', main: 'RUB', fx: FX })
    expect(f.month).toEqual({ from: '2027-01-01', to: '2027-01-31' })
    expect(f.expenses.map((p) => [p.task.id, p.date, p.amount])).toEqual([
      ['rent', '2027-01-05', 3500000],
      ['host', '2027-01-22', 96000],
    ])
    expect(f.expenseSum).toBe(3596000)
    expect(f.income.map((p) => [p.task.id, p.date])).toEqual([['salary', '2027-01-25']])
    expect(f.incomeSum).toBe(6000000)
  })

  it('обычные траты — медиана трёх полных месяцев по категориям, без платежей и категорий платежей', () => {
    const f = forecast({ tasks: TASKS, txns: HISTORY, today: '2026-12-21', main: 'RUB', fx: FX })
    expect(f.history).toBe(3)
    expect(f.months).toEqual(['2026-09', '2026-10', '2026-11'])
    // «Здоровье» было только в октябре: медиана 0 — в прогноз не входит.
    expect(f.typical?.cats).toEqual([{ category_id: 'food', sum: 2430000, months: [2310000, 2430000, 2690000] }])
    expect(f.typical?.sum).toBe(2430000)
  })

  it('нерегулярный доход — медиана, только когда истории три месяца; доход платежом не входит', () => {
    const f = forecast({ tasks: TASKS, txns: HISTORY, today: '2026-12-21', main: 'RUB', fx: FX })
    expect(f.irregular).toEqual({ sum: 1500000, months: [1500000, 900000, 2000000] })

    // Учёт с 1 октября: два полных месяца — обычные траты уже есть, нерегулярного дохода ещё нет.
    const two = HISTORY.filter((t) => t.date >= '2026-10-01')
    const g = forecast({ tasks: TASKS, txns: two, today: '2026-12-21', main: 'RUB', fx: FX })
    expect(g.history).toBe(2)
    expect(g.typical?.cats[0]).toEqual({ category_id: 'food', sum: 2560000, months: [2430000, 2690000] })
    expect(g.irregular).toBeNull()
  })

  it('меньше двух полных месяцев — только обязательные', () => {
    const one = HISTORY.filter((t) => t.date >= '2026-11-01')
    const f = forecast({ tasks: TASKS, txns: one, today: '2026-12-21', main: 'RUB', fx: FX })
    expect(f.history).toBe(1)
    expect(f.typical).toBeNull()
    expect(f.irregular).toBeNull()
    expect(f.expenseSum).toBe(3596000)
  })

  it('месяц считается полным, если учёт начат не позже его первой недели', () => {
    const from = (d: string) => forecast({ tasks: [], txns: [txn(d, 'expense', 100)], today: '2026-12-21', main: 'RUB', fx: FX }).history
    expect(from('2026-10-07')).toBe(2)
    expect(from('2026-10-08')).toBe(1)
    expect(from('2026-12-01')).toBe(0)
    expect(forecast({ tasks: [], txns: [], today: '2026-12-21', main: 'RUB', fx: FX }).history).toBe(0)
  })
})
