// Бюджеты по категориям расходов (SPEC.md 2.3): лимит на календарный месяц, «потрачено из», внимание с 80%,
// превышение — больше лимита. Считаются все расходы категории, в том числе записанные платежами.
import { db } from '../db'
import { formatMoney } from './currency'
import { type FxRates, toMain } from './fx'
import { loadFx } from './fxStore'
import { SETTINGS_ID } from './palette'
import { type Category, type Txn, inPeriod, periodRange, todayIso } from './stats'

export type BudgetState = 'ok' | 'warn' | 'over'
export type BudgetRow = { category: Category; budget: number; spent: number; state: BudgetState }

export const WARN_SHARE = 0.8

export function budgetState(spent: number, budget: number): BudgetState {
  return spent > budget ? 'over' : spent >= budget * WARN_SHARE ? 'warn' : 'ok'
}

/** Лимит категории в основной валюте; null — лимита нет (или курса для него нет). */
export function budgetInMain(c: Category, main: string, fx: FxRates | null | undefined): number | null {
  if (!c.budget || c.budget <= 0 || c.kind !== 'expense') return null
  return toMain({ amount: c.budget, currency: c.budget_currency ?? main }, main, fx)
}

export function categorySpent(txns: Txn[], categoryId: string, month: { from: string; to: string }, main: string, fx: FxRates | null | undefined): number {
  let sum = 0
  for (const t of txns) if (t.kind === 'expense' && t.category_id === categoryId && inPeriod(t, month)) sum += toMain(t, main, fx) ?? 0
  return sum
}

export function budgetRows(categories: Category[], txns: Txn[], month: { from: string; to: string }, main: string, fx: FxRates | null | undefined): BudgetRow[] {
  return categories
    .filter((c) => !c.archived)
    .flatMap((c) => {
      const budget = budgetInMain(c, main, fx)
      if (budget === null) return []
      const spent = categorySpent(txns, c.id, month, main, fx)
      return [{ category: c, budget, spent, state: budgetState(spent, budget) }]
    })
    .sort((a, b) => b.spent / b.budget - a.spent / a.budget)
}

/** Операция перевела категорию через порог — о чём предупредить. */
export function budgetCrossing(budget: number, before: number, after: number): Exclude<BudgetState, 'ok'> | null {
  const was = budgetState(before, budget)
  const now = budgetState(after, budget)
  if (now === was || now === 'ok') return null
  return now
}

/** Текст к уведомлению о записи расхода; null — порог не перейдён. */
export function budgetNote(name: string, budget: number, before: number, after: number, cur: string): string | null {
  const c = budgetCrossing(budget, before, after)
  if (c === 'over') return `«${name}»: бюджет превышен на ${formatMoney(after - budget, cur)}`
  if (c === 'warn') return `«${name}»: ${Math.floor((after / budget) * 100)}% бюджета, осталось ${formatMoney(budget - after, cur)}`
  return null
}

/** Какая доля месяца прошла к концу дня today. */
export function monthPace(today: string, month: { from: string; to: string }): number {
  const days = Number(month.to.slice(8, 10))
  return Math.min(1, Number(today.slice(8, 10)) / days)
}

/**
 * После записи нового расхода: перешла ли категория порог бюджета в текущем месяце. Текст — дописать к уведомлению.
 * Операции прошлых месяцев не предупреждают: тот месяц уже прошёл.
 */
export async function budgetNotice(txnId: string): Promise<string | null> {
  const row = await db.objects.get(txnId)
  const t = row && !row.data.deleted ? ({ ...row.data, id: row.id } as Txn) : null
  if (!t || t.kind !== 'expense' || !t.category_id) return null
  const month = periodRange('month', todayIso())
  if (!inPeriod(t, month)) return null
  const catRow = await db.objects.get(t.category_id)
  if (!catRow || catRow.data.deleted) return null
  const cat = { ...catRow.data, id: catRow.id } as Category
  const main = ((await db.objects.get(SETTINGS_ID))?.data.main_currency as string | undefined) ?? 'RUB'
  const fx = (await loadFx()) ?? null
  const budget = budgetInMain(cat, main, fx)
  if (budget === null) return null
  const txns = (await db.objects.where('type').equals('txn').toArray()).filter((o) => !o.data.deleted).map((o) => ({ ...o.data, id: o.id }) as Txn)
  const after = categorySpent(txns, cat.id, month, main, fx)
  return budgetNote(cat.name, budget, after - (toMain(t, main, fx) ?? 0), after, main)
}
