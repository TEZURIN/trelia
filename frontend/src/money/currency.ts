// Валюты: весь список ISO 4217 берём у браузера (Intl), число знаков — оттуда же (SPEC.md 2.3).
// Суммы везде — целые числа в минимальных единицах (копейки), никакой дробной арифметики.
const digitsCache = new Map<string, number>()

export function currencyDigits(code: string): number {
  let d = digitsCache.get(code)
  if (d === undefined) {
    d = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2
    digitsCache.set(code, d)
  }
  return d
}

const fmtCache = new Map<string, Intl.NumberFormat>()
function fmt(code: string, frac: number) {
  const key = `${code}:${frac}`
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: code, minimumFractionDigits: frac, maximumFractionDigits: frac })
    fmtCache.set(key, f)
  }
  return f
}

/** 124000 RUB → «1 240 ₽»; копейки показываются, только если они есть. */
export function formatMoney(minor: number, code: string): string {
  const d = currencyDigits(code)
  const scale = 10 ** d
  const frac = minor % scale === 0 ? 0 : d
  return fmt(code, frac).format(minor / scale)
}

/** Сумма без знака валюты — для поля ввода и подписей. */
export function formatPlain(minor: number, code: string): string {
  const d = currencyDigits(code)
  const scale = 10 ** d
  return new Intl.NumberFormat('ru-RU', { minimumFractionDigits: minor % scale === 0 ? 0 : d, maximumFractionDigits: d }).format(minor / scale)
}

export function currencySymbol(code: string): string {
  return fmt(code, 0).formatToParts(0).find((p) => p.type === 'currency')?.value ?? code
}

export function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames(['ru'], { type: 'currency' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Все валюты, которые знает браузер (ISO 4217). */
export function allCurrencies(): string[] {
  try {
    return Intl.supportedValuesOf('currency')
  } catch {
    return ['RUB', 'USD', 'EUR', 'CNY', 'KZT', 'BYN', 'TRY', 'GEL', 'AMD', 'UAH', 'GBP', 'JPY']
  }
}
