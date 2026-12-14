// Вклады: проценты по ставке, сроку и капитализации. Оценка — от текущего остатка счёта (банк считает по
// фактическим остаткам каждого дня, так что это «примерно», о чём и сказано в интерфейсе). Без капитализации —
// простые проценты (дни / 365); с ежемесячной — сложные: полные месяцы со дня открытия, хвост — простыми.
export type Capitalization = 'monthly' | 'none'
export type DepositTerms = {
  /** Ставка, % годовых. */
  rate: number
  /** YYYY-MM-DD */
  opened: string
  /** YYYY-MM-DD; нет — бессрочный (накопительный счёт). */
  until?: string | null
  capitalization: Capitalization
}

const DAY = 86_400_000
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY)

function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}

/** Сумма на дату `to` (в тех же единицах, что principal), если на дату `opened` лежало principal. */
export function grow(principal: number, t: DepositTerms, to: string): number {
  const end = t.until && t.until < to ? t.until : to
  if (end <= t.opened || t.rate <= 0) return principal
  const r = t.rate / 100
  if (t.capitalization === 'none') return principal * (1 + (r * days(t.opened, end)) / 365)
  let months = 0
  while (addMonths(t.opened, months + 1) <= end) months++
  const atMonths = principal * (1 + r / 12) ** months
  return atMonths * (1 + (r * days(addMonths(t.opened, months), end)) / 365)
}

export type DepositEstimate = {
  /** Набежало с открытия по сегодня (минимальные единицы). */
  earned: number
  /** Будет к концу срока (весь вклад) и сколько из этого — проценты; нет срока — null. */
  atEnd: { date: string; total: number; interest: number } | null
  /** Примерно в месяц сейчас. */
  perMonth: number
  closed: boolean
}

/**
 * Оценка по вкладу. balance — остаток сейчас (с уже записанными процентами, если их записывали операциями):
 * считаем его вложенным в день открытия, проценты — сверху.
 */
export function estimateDeposit(balance: number, t: DepositTerms, today: string): DepositEstimate {
  const closed = !!t.until && t.until <= today
  const earned = Math.round(grow(balance, t, today) - balance)
  const atEnd = t.until ? { date: t.until, total: Math.round(grow(balance, t, t.until)), interest: Math.round(grow(balance, t, t.until) - balance) } : null
  // В месяц сейчас: с капитализацией — от остатка вместе с набежавшим, без — от остатка.
  const base = t.capitalization === 'monthly' ? balance + earned : balance
  const perMonth = closed ? 0 : Math.round((base * t.rate) / 100 / 12)
  return { earned, atEnd, perMonth, closed }
}

export function depositTerms(a: { kind?: string; rate?: number | null; opened?: string | null; until?: string | null; capitalization?: string | null }): DepositTerms | null {
  if (a.kind !== 'deposit' || !a.rate || !a.opened) return null
  return { rate: a.rate, opened: a.opened, until: a.until ?? null, capitalization: a.capitalization === 'none' ? 'none' : 'monthly' }
}
