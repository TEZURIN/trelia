// Деньги: балансы счетов, периоды, суммы по категориям. Чистые функции над расшифрованными объектами.
export type AccountKind = 'cash' | 'card' | 'deposit' | 'other'
export type Account = {
  id: string
  name: string
  currency: string
  initial: number
  kind?: AccountKind
  archived?: boolean
  order?: number
  // Вклад (money/deposit.ts): ставка % годовых, даты открытия и окончания, капитализация.
  rate?: number | null
  opened?: string | null
  until?: string | null
  capitalization?: 'monthly' | 'none' | null
}
export type CategoryKind = 'expense' | 'income'
export type Category = {
  id: string
  name: string
  kind: CategoryKind
  icon: string
  color: string
  order: number
  archived?: boolean
  /** Бюджет на месяц (только расходы): в минимальных единицах budget_currency (по умолчанию — основной валюты). */
  budget?: number | null
  budget_currency?: string | null
}
export type TxnKind = 'expense' | 'income' | 'transfer'
export type Txn = {
  id: string
  kind: TxnKind
  /** В минимальных единицах валюты счёта. */
  amount: number
  currency: string
  account_id: string
  to_account_id?: string
  /** Для перевода: сколько пришло на второй счёт (в его валюте). */
  to_amount?: number
  category_id?: string
  /** YYYY-MM-DD */
  date: string
  comment?: string
  tags?: string[]
  /** Расход записан отметкой регулярного платежа. */
  task_id?: string
  /** Курс на момент записи: сколько основной валюты rate_to стоит 1 единица валюты операции (SPEC.md 5.6). */
  rate?: number | null
  rate_to?: string | null
  /** Отпечаток кассового чека из QR (fn:i:fp) — узнать, что этот чек уже записан. */
  receipt?: string
  /** Кто добавил (id пользователя) — только у операций группы. */
  by?: string
}

export function accountBalances(accounts: Account[], txns: Txn[]): Map<string, number> {
  const b = new Map(accounts.map((a) => [a.id, a.initial]))
  const add = (id: string | undefined, v: number) => {
    if (id && b.has(id)) b.set(id, b.get(id)! + v)
  }
  for (const t of txns) {
    if (t.kind === 'expense') add(t.account_id, -t.amount)
    else if (t.kind === 'income') add(t.account_id, t.amount)
    else {
      add(t.account_id, -t.amount)
      add(t.to_account_id, t.to_amount ?? t.amount)
    }
  }
  return b
}

// ---------- периоды (даты строками YYYY-MM-DD, считаем в UTC — без сюрпризов с часовыми поясами) ----------

export type PeriodKind = 'day' | 'week' | 'month' | 'year'
export type Period = { kind: PeriodKind; from: string; to: string; label: string }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const parse = (s: string) => new Date(`${s}T00:00:00Z`)
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate()

export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ru-RU', { ...o, timeZone: 'UTC' })

export function periodRange(kind: PeriodKind, anchor: string): Period {
  const d = parse(anchor)
  const y = d.getUTCFullYear()
  const m = d.getUTCMonth()
  if (kind === 'day') return { kind, from: anchor, to: anchor, label: fmt({ day: 'numeric', month: 'long' }).format(d) }
  if (kind === 'week') {
    const shift = (d.getUTCDay() + 6) % 7 // понедельник = 0
    const from = new Date(d)
    from.setUTCDate(d.getUTCDate() - shift)
    const to = new Date(from)
    to.setUTCDate(from.getUTCDate() + 6)
    const short = fmt({ day: 'numeric', month: 'short' })
    return { kind, from: iso(from), to: iso(to), label: `${short.format(from)} – ${short.format(to)}` }
  }
  if (kind === 'month') {
    const from = new Date(Date.UTC(y, m, 1))
    return { kind, from: iso(from), to: iso(new Date(Date.UTC(y, m, daysIn(y, m)))), label: `${cap(fmt({ month: 'long' }).format(from))} ${y}` }
  }
  return { kind, from: `${y}-01-01`, to: `${y}-12-31`, label: String(y) }
}

/** Сдвинуть опорную дату на n периодов; конец месяца не «перепрыгивает» (31 марта − 1 мес = 28 февраля). */
export function shiftPeriod(kind: PeriodKind, anchor: string, n: number): string {
  const d = parse(anchor)
  if (kind === 'day') d.setUTCDate(d.getUTCDate() + n)
  else if (kind === 'week') d.setUTCDate(d.getUTCDate() + 7 * n)
  else {
    const months = kind === 'month' ? n : 12 * n
    const y = d.getUTCFullYear()
    const m = d.getUTCMonth() + months
    const ty = y + Math.floor(m / 12)
    const tm = ((m % 12) + 12) % 12
    return iso(new Date(Date.UTC(ty, tm, Math.min(d.getUTCDate(), daysIn(ty, tm)))))
  }
  return iso(d)
}

export function inPeriod(t: { date: string }, p: { from: string; to: string }) {
  return t.date >= p.from && t.date <= p.to
}

/**
 * Суммы операций типа kind по категориям за период в основной валюте, крупные первыми.
 * value — сумма операции в основной валюте (null — курса нет: операция не входит, валюта — в missing).
 */
export function categoryTotals(txns: Txn[], p: { from: string; to: string }, kind: CategoryKind, value: (t: Txn) => number | null) {
  const sums = new Map<string, number>()
  const missing = new Set<string>()
  for (const t of txns) {
    if (t.kind !== kind || !inPeriod(t, p)) continue
    const v = value(t)
    if (v === null) {
      missing.add(t.currency)
      continue
    }
    const k = t.category_id ?? ''
    sums.set(k, (sums.get(k) ?? 0) + v)
  }
  return {
    totals: [...sums.entries()].map(([category_id, sum]) => ({ category_id, sum })).sort((a, b) => b.sum - a.sum),
    missing: [...missing].sort(),
  }
}

/**
 * Средние траты по категориям в месяц: за последние полные месяцы (до `upTo`, не больше 6), но не раньше месяца
 * первой записанной операции этого вида — иначе у нового пользователя среднее размывалось бы пустыми месяцами.
 * Месяцы без трат в категории считаются нулём (это и есть «в среднем»). months — сколько месяцев вошло.
 */
export function categoryAverages(txns: Txn[], today: string, kind: CategoryKind, value: (t: Txn) => number | null, upTo = 6): { months: number; avg: Map<string, number> } {
  const first = txns.reduce<string | null>((m, t) => (t.kind === kind && (!m || t.date < m) ? t.date : m), null)
  const cur = periodRange('month', today)
  let from = cur.from
  let months = 0
  while (months < upTo) {
    const prev = shiftPeriod('month', from, -1)
    if (!first || prev.slice(0, 7) < first.slice(0, 7)) break
    from = prev
    months++
  }
  if (!months) return { months: 0, avg: new Map() }
  const { totals } = categoryTotals(txns, { from, to: addDaysIso(cur.from, -1) }, kind, value)
  return { months, avg: new Map(totals.map((x) => [x.category_id, Math.round(x.sum / months)])) }
}

function addDaysIso(d: string, n: number): string {
  const t = new Date(`${d}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
