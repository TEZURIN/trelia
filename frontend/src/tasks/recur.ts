// Повторы задач (SPEC.md 2.1) и регулярные платежи (2.4.2). Даты — строки YYYY-MM-DD, считаем в UTC.
export type Recurrence =
  | { kind: 'daily' }
  /** Дни недели: 1 = пн … 7 = вс. */
  | { kind: 'weekly'; days: number[] }
  | { kind: 'monthly'; day: number }
  /** day — число, на которое задача поставлена изначально: 29 февраля в невисокосный год — 28-е, а потом снова 29-е. */
  | { kind: 'yearly'; day?: number }
  /** Через N дней после выполнения. */
  | { kind: 'after'; days: number }

export type EndRule = { mode: 'never' } | { mode: 'date'; until: string } | { mode: 'count'; count: number }

const parse = (s: string) => new Date(`${s}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
export const addDays = (s: string, n: number) => {
  const d = parse(s)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
/** 1 = пн … 7 = вс */
export const weekday = (s: string) => ((parse(s).getUTCDay() + 6) % 7) + 1

export function nextDue(r: Recurrence, due: string, completedOn: string = due): string {
  switch (r.kind) {
    case 'daily':
      return addDays(due, 1)
    case 'weekly': {
      const days = r.days.length ? r.days : [weekday(due)]
      for (let i = 1; i <= 7; i++) {
        const d = addDays(due, i)
        if (days.includes(weekday(d))) return d
      }
      return addDays(due, 7)
    }
    case 'monthly': {
      const d = parse(due)
      const y = d.getUTCFullYear() + (d.getUTCMonth() === 11 ? 1 : 0)
      const m = (d.getUTCMonth() + 1) % 12
      return iso(new Date(Date.UTC(y, m, Math.min(r.day, daysIn(y, m)))))
    }
    case 'yearly': {
      const d = parse(due)
      const y = d.getUTCFullYear() + 1
      const m = d.getUTCMonth()
      return iso(new Date(Date.UTC(y, m, Math.min(r.day ?? d.getUTCDate(), daysIn(y, m)))))
    }
    case 'after':
      return addDays(completedOn, Math.max(1, r.days))
  }
}

export type RecurringTask = { due_date: string; recurrence: Recurrence; amount?: number; end?: EndRule; paid?: number }

/**
 * Отметили повторяющуюся задачу в день `today`. Обычная задача переезжает на ближайший срок после сегодня;
 * платёж — ровно на один период (каждый пропущенный платёж оплачивается отдельно).
 * paid — сколько раз уже выполнено (для платежей и правила «число раз»).
 */
export function completeRecurring(t: RecurringTask, today: string): { next: string | null; finished: boolean; paid: number } {
  const isPayment = !!t.amount
  const counted = isPayment || t.end?.mode === 'count'
  const paid = (t.paid ?? 0) + (counted ? 1 : 0)
  if (t.end?.mode === 'count' && paid >= t.end.count) return { next: null, finished: true, paid }
  let next = nextDue(t.recurrence, t.due_date, today)
  if (!isPayment && t.recurrence.kind !== 'after') {
    for (let guard = 0; next <= today && guard < 10_000; guard++) next = nextDue(t.recurrence, next, today)
  }
  if (t.end?.mode === 'date' && next > t.end.until) return { next: null, finished: true, paid }
  return { next, finished: false, paid }
}

const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
const EVERY = ['каждый', 'каждый', 'каждую', 'каждый', 'каждую', 'каждую', 'каждое']
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}

export function describeRecurrence(r: Recurrence): string {
  switch (r.kind) {
    case 'daily':
      return 'каждый день'
    case 'weekly': {
      const d = [...r.days].sort()
      if (d.join() === '1,2,3,4,5') return 'по будням'
      if (d.join() === '6,7') return 'по выходным'
      if (d.length === 1) return `${EVERY[d[0] - 1]} ${WD[d[0] - 1]}`
      return d.map((x) => WD[x - 1]).join(', ')
    }
    case 'monthly':
      return `${r.day} числа`
    case 'yearly':
      return 'каждый год'
    case 'after':
      return `через ${r.days} ${plural(r.days, 'день', 'дня', 'дней')} после выполнения`
  }
}
