// Операции из CSV: Monefy (date, account, category, amount, currency, converted amount, currency, description)
// и почти любая выгрузка банка или другого учёта. Столбцы угадываются по названиям (рус./англ.), человек
// проверяет и поправляет перед импортом. Дата — дд.мм.гггг / мм/дд/гггг / гггг-мм-дд: порядок по самим датам
// (число больше 12 — это день). Сумма — «1 234,56», «-1,234.56», «1234.56 ₽». Вид — столбец «тип» (расход/доход),
// иначе знак суммы: минус — расход; можно сказать «все суммы — расходы».
import { currencyDigits } from '../money/currency'
import { fingerprint } from './csv'

export type MoneyField = 'date' | 'amount' | 'category' | 'account' | 'currency' | 'comment' | 'kind'
export type Mapping = Partial<Record<MoneyField, number>>
export type DateOrder = 'dmy' | 'mdy' | 'ymd'
export type MoneyOptions = { dateOrder: DateOrder; allExpenses: boolean; defaultCurrency: string; defaultAccount: string }
export type ImportTxn = {
  key: string
  date: string
  kind: 'expense' | 'income'
  /** В минимальных единицах, положительная. */
  amount: number
  currency: string
  account: string
  category: string
  comment: string
}
export type MoneyProblem = { line: number; reason: string }

export const FIELD_LABELS: Record<MoneyField, string> = {
  date: 'Дата',
  amount: 'Сумма',
  category: 'Категория',
  account: 'Счёт',
  currency: 'Валюта',
  comment: 'Комментарий',
  kind: 'Расход / доход',
}

const ALIASES: Record<MoneyField, string[]> = {
  date: ['date', 'дата', 'дата операции', 'transaction date', 'дата платежа', 'день'],
  amount: ['amount', 'сумма', 'сумма операции', 'sum', 'сумма платежа', 'value'],
  category: ['category', 'категория'],
  account: ['account', 'счёт', 'счет', 'карта', 'wallet', 'кошелёк', 'кошелек'],
  currency: ['currency', 'валюта', 'валюта операции'],
  comment: ['description', 'comment', 'note', 'notes', 'memo', 'описание', 'комментарий', 'примечание', 'назначение'],
  kind: ['type', 'тип', 'вид', 'kind', 'тип операции'],
}

export function guessMapping(header: string[]): Mapping {
  const h = header.map((x) => x.trim().toLowerCase())
  const map: Mapping = {}
  const taken = new Set<number>()
  for (const field of Object.keys(ALIASES) as MoneyField[]) {
    // Сначала точное совпадение (Monefy: «amount», а не «converted amount»), потом — начало названия.
    let i = h.findIndex((x, j) => !taken.has(j) && ALIASES[field].includes(x))
    if (i < 0) i = h.findIndex((x, j) => !taken.has(j) && ALIASES[field].some((a) => x.startsWith(a)))
    if (i >= 0) {
      map[field] = i
      taken.add(i)
    }
  }
  return map
}

const DATE_YMD = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/
const DATE_XYZ = /^(\d{1,2})[-./](\d{1,2})[-./](\d{2,4})/

export function guessDateOrder(values: string[]): DateOrder {
  let dayFirst = false
  let monthFirst = false
  for (const v of values) {
    const s = v.trim()
    if (DATE_YMD.test(s)) return 'ymd'
    const m = DATE_XYZ.exec(s)
    if (!m) continue
    if (+m[1] > 12) dayFirst = true
    if (+m[2] > 12) monthFirst = true
  }
  return monthFirst && !dayFirst ? 'mdy' : 'dmy'
}

const pad = (n: number) => String(n).padStart(2, '0')

export function parseDateValue(s: string, order: DateOrder): string | null {
  const t = s.trim()
  let y: number, m: number, d: number
  const ymd = DATE_YMD.exec(t)
  if (ymd) [y, m, d] = [+ymd[1], +ymd[2], +ymd[3]]
  else {
    const x = DATE_XYZ.exec(t)
    if (!x) return null
    y = +x[3] < 100 ? 2000 + +x[3] : +x[3]
    ;[d, m] = order === 'mdy' ? [+x[2], +x[1]] : [+x[1], +x[2]]
  }
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  if (m < 1 || m > 12 || d < 1 || d > days || y < 1970 || y > 2100) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** «1 234,56» / «-1,234.56» / «(500)» / «1234.56 ₽» → число со знаком; не число — null. */
export function parseAmount(s: string): number | null {
  let t = s.trim().replace(/[\s  ']/g, '')
  let neg = false
  if (/^\(.*\)$/.test(t)) {
    neg = true
    t = t.slice(1, -1)
  }
  t = t.replace(/[^\d,.+−-]/g, '')
  if (/^[-−]/.test(t)) neg = !neg
  t = t.replace(/^[+−-]+/, '')
  if (!/\d/.test(t) || /[+−-]/.test(t)) return null
  const lastComma = t.lastIndexOf(',')
  const lastDot = t.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // Оба есть — последний из них дробный.
    t = lastComma > lastDot ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '')
  } else if (lastComma >= 0) {
    // Только запятые: одна и 1–2 цифры после — дробная часть, иначе разделители тысяч.
    t = (t.match(/,/g) ?? []).length === 1 && /,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '')
  } else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, '')
  const v = Number(t)
  return Number.isFinite(v) ? (neg ? -v : v) : null
}

const INCOME_WORDS = /^(income|доход|поступление|зачисление|приход|credit|пополнение)/i
const EXPENSE_WORDS = /^(expense|расход|списание|покупка|оплата|debit|трата)/i

export function buildTxns(rows: string[][], map: Mapping, opts: MoneyOptions): { txns: ImportTxn[]; problems: MoneyProblem[] } {
  const txns: ImportTxn[] = []
  const problems: MoneyProblem[] = []
  const seen = new Map<string, number>()
  const cell = (r: string[], f: MoneyField) => (map[f] !== undefined ? (r[map[f]!] ?? '').trim() : '')
  rows.forEach((r, i) => {
    const line = i + 2 // +1 заголовок, +1 счёт с единицы
    const date = parseDateValue(cell(r, 'date'), opts.dateOrder)
    if (!date) return void problems.push({ line, reason: `дата «${cell(r, 'date')}» не разобралась` })
    const value = parseAmount(cell(r, 'amount'))
    if (value === null) return void problems.push({ line, reason: `сумма «${cell(r, 'amount')}» не разобралась` })
    if (value === 0) return void problems.push({ line, reason: 'сумма 0' })
    const kindText = cell(r, 'kind')
    const kind: 'expense' | 'income' = opts.allExpenses
      ? 'expense'
      : INCOME_WORDS.test(kindText)
        ? 'income'
        : EXPENSE_WORDS.test(kindText)
          ? 'expense'
          : value < 0
            ? 'expense'
            : 'income'
    const currency = (cell(r, 'currency').toUpperCase().match(/^[A-Z]{3}$/)?.[0] ?? opts.defaultCurrency) || 'RUB'
    const amount = Math.round(Math.abs(value) * 10 ** currencyDigits(currency))
    const base = fingerprint(r.join('\u0001'))
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    txns.push({
      key: `csv:${base}:${n}`,
      date,
      kind,
      amount,
      currency,
      account: cell(r, 'account') || opts.defaultAccount,
      category: cell(r, 'category'),
      comment: cell(r, 'comment'),
    })
  })
  return { txns, problems }
}
