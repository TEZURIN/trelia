// Бюджеты по категориям (SPEC.md 2.3): лимит на месяц, «потрачено из», предупреждение с 80% и при превышении.
import { describe, expect, it } from 'vitest'

import { budgetCrossing, budgetNote, budgetRows, budgetState, monthPace } from './budgets'
import type { Category, Txn } from './stats'

const cat = (id: string, f: Partial<Category & { budget: number | null; budget_currency: string }> = {}) =>
  ({ id, name: id, kind: 'expense', icon: 'x', color: 'blue', order: 0, ...f }) as Category
const txn = (date: string, category_id: string, amount: number, f: Partial<Txn> = {}): Txn => ({
  id: `${date}-${category_id}-${amount}`,
  kind: 'expense',
  amount,
  currency: 'RUB',
  account_id: 'a',
  date,
  category_id,
  ...f,
})
const FX = { date: '2026-12-01', base: 'USD' as const, rates: { USD: 1, RUB: 80 }, sources: [] }
const DEC = { from: '2026-12-01', to: '2026-12-31' }
const sp = (s: string | null) => s?.replace(/[\u00a0\u202f]/g, ' ') ?? null

describe('бюджеты', () => {
  it('потрачено за месяц по категориям с лимитом, в основной валюте; самые израсходованные — первыми', () => {
    const cats = [
      cat('cafe', { budget: 1_000_000 }),
      cat('food', { budget: 2_000_000 }),
      cat('fun'), // без лимита — не показывается
      cat('old', { budget: 500_000, archived: true }),
      cat('salary', { kind: 'income', budget: 100 }),
    ]
    const txns = [
      txn('2026-12-03', 'cafe', 450_000),
      txn('2026-12-20', 'cafe', 2_000, { currency: 'USD', rate: 80, rate_to: 'RUB' }), // $20 → 1 600 ₽
      txn('2026-11-30', 'cafe', 900_000), // прошлый месяц
      txn('2026-12-05', 'food', 300_000),
      txn('2026-12-05', 'fun', 300_000),
      txn('2026-12-06', 'cafe', 50_000, { kind: 'income' }),
    ]
    expect(budgetRows(cats, txns, DEC, 'RUB', FX).map((r) => [r.category.id, r.spent, r.budget, r.state])).toEqual([
      ['cafe', 610_000, 1_000_000, 'ok'],
      ['food', 300_000, 2_000_000, 'ok'],
    ])
  })

  it('лимит в другой валюте (сменили основную) — пересчитывается по курсу', () => {
    const rows = budgetRows([cat('cafe', { budget: 10_000, budget_currency: 'USD' })], [txn('2026-12-03', 'cafe', 400_000)], DEC, 'RUB', FX)
    expect(rows[0]).toMatchObject({ budget: 800_000, spent: 400_000 })
  })

  it('состояние: до 80% — спокойно, с 80% — внимание, больше лимита — превышен', () => {
    expect([79, 80, 100, 101].map((p) => budgetState(p, 100))).toEqual(['ok', 'warn', 'warn', 'over'])
  })

  it('предупреждение — только когда операция перешла порог', () => {
    expect(budgetCrossing(100, 70, 85)).toBe('warn')
    expect(budgetCrossing(100, 85, 95)).toBeNull()
    expect(budgetCrossing(100, 90, 110)).toBe('over')
    expect(budgetCrossing(100, 70, 120)).toBe('over')
    expect(budgetCrossing(100, 110, 120)).toBeNull()
  })

  it('текст к уведомлению о записи', () => {
    expect(sp(budgetNote('Кафе', 1_000_000, 700_000, 850_000, 'RUB'))).toBe('«Кафе»: 85% бюджета, осталось 1 500 ₽')
    expect(sp(budgetNote('Кафе', 1_000_000, 900_000, 1_070_000, 'RUB'))).toBe('«Кафе»: бюджет превышен на 700 ₽')
    expect(budgetNote('Кафе', 1_000_000, 100_000, 200_000, 'RUB')).toBeNull()
  })

  it('сколько месяца прошло — отметка «по плану на сегодня»', () => {
    expect(monthPace('2026-12-15', DEC)).toBeCloseTo(15 / 31)
    expect(monthPace('2026-12-31', DEC)).toBe(1)
  })
})
