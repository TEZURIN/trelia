// Задача и списки: «Сегодня», «Предстоящее», сумма к оплате за период.
import { type FxRates, toMain } from '../money/fx'
import { type EndRule, type Recurrence, addDays, nextDue } from './recur'

export type Priority = 1 | 2 | 3 | 4
export type Task = {
  id: string
  title: string
  note_md?: string
  project_id?: string
  /** Подзадача (один уровень). */
  parent_id?: string
  due_date?: string
  due_time?: string
  /** 1 — самый важный, 4 — обычный. */
  priority: Priority
  tags?: string[]
  recurrence?: Recurrence
  end?: EndRule
  /** Сколько раз выполнено (для платежей и «число раз»). */
  paid?: number
  done_at?: string
  // Регулярный платёж — задача с суммой (SPEC.md 2.4.2).
  amount?: number
  /** Платёж — расход (по умолчанию) или поступление (зарплата): при отметке пишется операция этого вида. */
  pay_kind?: 'expense' | 'income'
  currency?: string
  account_id?: string
  category_id?: string
  order?: number
}

export type Project = { id: string; name: string; color: string; order: number; archived?: boolean }

const open = (t: Task) => !t.done_at && !t.parent_id

function byPriorityTime(a: Task, b: Task) {
  return a.priority - b.priority || (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)
}

export function splitToday(tasks: Task[], today: string) {
  const live = tasks.filter((t) => open(t) && t.due_date)
  return {
    overdue: live.filter((t) => t.due_date! < today).sort((a, b) => a.due_date!.localeCompare(b.due_date!) || byPriorityTime(a, b)),
    today: live.filter((t) => t.due_date === today).sort(byPriorityTime),
  }
}

export function groupUpcoming(tasks: Task[], from: string, days: number) {
  const to = addDays(from, days - 1)
  const live = tasks.filter((t) => open(t) && t.due_date && t.due_date >= from && t.due_date <= to)
  const groups = new Map<string, Task[]>()
  for (const t of live.sort((a, b) => a.due_date!.localeCompare(b.due_date!) || byPriorityTime(a, b))) groups.set(t.due_date!, [...(groups.get(t.due_date!) ?? []), t])
  return [...groups].map(([date, tasks]) => ({ date, tasks }))
}

export function sortTasks(tasks: Task[]) {
  return [...tasks].sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || byPriorityTime(a, b))
}

/**
 * Сколько платежей в валюте `currency` приходится на период [from, to] с учётом повторов и окончания.
 * Просроченные (до from) входят, только если период — текущий (содержит today): их ещё предстоит оплатить.
 */
export type DuePayment = { task: Task; date: string; amount: number }

/** Платежи периода по датам (сумма каждого — в валюте currency по курсу; без курса — не входит). По умолчанию — расходы. */
export function paymentsInRange(
  tasks: Task[],
  from: string,
  to: string,
  currency: string,
  today: string,
  fx?: FxRates | null,
  kind: 'expense' | 'income' = 'expense',
): DuePayment[] {
  const current = from <= today && today <= to
  const out: DuePayment[] = []
  for (const t of tasks) {
    if (!t.amount || t.done_at || !t.due_date || (t.pay_kind ?? 'expense') !== kind) continue
    const each = toMain({ amount: t.amount, currency: t.currency ?? currency }, currency, fx)
    if (each === null) continue
    let d: string | null = t.due_date
    let k = t.paid ?? 0
    for (let guard = 0; d && d <= to && guard < 1000; guard++) {
      if (d >= from || current) out.push({ task: t, date: d, amount: each })
      if (!t.recurrence) break
      k += 1
      if (t.end?.mode === 'count' && k >= t.end.count) break
      d = nextDue(t.recurrence, d, d)
      if (t.end?.mode === 'date' && d > t.end.until) break
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.task.id.localeCompare(b.task.id))
}

export function dueInRange(tasks: Task[], from: string, to: string, currency: string, today: string, fx?: FxRates | null): number {
  return paymentsInRange(tasks, from, to, currency, today, fx).reduce((n, p) => n + p.amount, 0)
}
