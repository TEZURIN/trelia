// Клавиатура-калькулятор для суммы (SPEC.md 2.3): цифры, запятая, «+», «−», стереть.
// Выражение хранится строкой как его видит пользователь: «250+120,5».
export const BACKSPACE = '⌫'
const OPS = '+-'

function lastNumber(expr: string): string {
  const m = expr.match(/[0-9,]*$/)
  return m ? m[0] : ''
}

/** Следующее состояние строки после нажатия клавиши. digits — знаков после запятой у валюты. */
export function keypad(expr: string, key: string, digits: number): string {
  if (key === BACKSPACE) return expr.slice(0, -1)
  const k = key === '−' ? '-' : key === '.' ? ',' : key
  const last = expr.at(-1) ?? ''
  if (OPS.includes(k)) {
    if (!expr) return expr // с операции не начинаем
    if (OPS.includes(last)) return expr.slice(0, -1) + k // заменить знак
    if (last === ',') return expr.slice(0, -1) + k
    return expr + k
  }
  const num = lastNumber(expr)
  if (k === ',') {
    if (digits === 0 || num.includes(',')) return expr
    return expr + (num === '' ? '0,' : ',')
  }
  if (!/^[0-9]$/.test(k)) return expr
  if (num.includes(',')) {
    if (num.split(',')[1].length >= digits) return expr
    return expr + k
  }
  if (num === '0') return expr.slice(0, -1) + k // без ведущих нулей
  if (num.length >= 12) return expr
  return expr + k
}

/** Значение выражения в минимальных единицах; null — не сумма (пусто, ноль или меньше нуля). */
export function evalAmount(expr: string, digits: number): number | null {
  const clean = expr.replace(/[+-]$/, '').replace(/\./g, ',')
  if (!clean) return null
  const scale = 10 ** digits
  let total = 0
  for (const m of clean.matchAll(/([+-]?)([0-9]+)(?:,([0-9]*))?/g)) {
    const frac = (m[3] ?? '').slice(0, digits).padEnd(digits, '0')
    const v = Number(m[2]) * scale + (digits ? Number(frac) : 0)
    total += m[1] === '-' ? -v : v
  }
  return total > 0 ? total : null
}

/** Для показа: «250+120,5» → «250 + 120,5», тысячи с пробелом. */
export function prettyExpr(expr: string): string {
  return expr
    .replace(/[0-9]+/g, (d, i: number) => (expr[i - 1] === ',' ? d : Number(d).toLocaleString('ru-RU')))
    .replace(/([+-])/g, (o) => ` ${o === '-' ? '−' : '+'} `)
}

/**
 * Сумма, набранная в обычном поле (остаток счёта, платёж, бюджет, перевод), в минимальных единицах со знаком;
 * null — не сумма. Понимает «1 500», «1500,50», «1.500,00», «1,500.00», «-200», «₽ 300». Буквы, «1e5», лишние
 * знаки после запятой и больше 12 цифр в целой части — не сумма (лучше переспросить, чем записать не то).
 * Один разделитель: дробный, если после него не больше цифр, чем у валюты, иначе — тысячи (группы по 3).
 */
export function parseTyped(raw: string, digits: number): number | null {
  let t = raw.trim().replace(/[\s  ']/g, '').replace(/^(₽|\$|€|£|¥)|(₽|\$|€|£|¥|руб\.?|р\.?)$/gi, '')
  let sign = 1
  if (/^[-−+]/.test(t)) {
    if (t[0] !== '+') sign = -1
    t = t.slice(1)
  }
  if (!/^\d[\d.,]*$/.test(t) || /[.,]$/.test(t)) return null
  const seps = [...t.matchAll(/[.,]/g)].map((m) => m.index!)
  let int = t
  let frac = ''
  if (seps.length) {
    const last = seps.at(-1)!
    const kinds = new Set(seps.map((i) => t[i]))
    const tail = t.slice(last + 1)
    // Последний — дробный, если: разделители разные (1.500,00), или он один и после него ≤ digits цифр.
    const decimal = kinds.size > 1 || (seps.length === 1 && tail.length <= digits)
    const head = decimal ? t.slice(0, last) : t
    if (decimal) frac = tail
    const groups = head.split(/[.,]/)
    // Тысячи — только группами по 3 цифры и не с нуля: «12,34,5» и «0,005» — опечатка, а не число.
    if (groups.length > 1 && (groups[0].length > 3 || groups[0].startsWith('0') || groups.slice(1).some((g) => g.length !== 3))) return null
    if (decimal && kinds.size > 1 && new Set(head.match(/[.,]/g) ?? []).size > 1) return null
    int = groups.join('')
  }
  if (frac.length > digits) return null
  int = int.replace(/^0+(?=\d)/, '')
  if (int.length > 12) return null
  return sign * (Number(int) * 10 ** digits + (digits ? Number(frac.padEnd(digits, '0')) : 0))
}
