// Курсы валют (SPEC.md 5.6). Сервер отдаёт «единиц валюты за 1 USD»; устройство хранит последний снимок
// (meta.fx) и работает с ним офлайн. В операции в другой валюте сохраняется курс на момент записи
// (rate — сколько основной валюты rate_to стоит 1 единица валюты операции); отчёты — в основной валюте.
import { currencyDigits } from './currency'

export type FxRates = { date: string; base: 'USD'; rates: Record<string, number>; sources: string[] }
export type Priced = { amount: number; currency: string; rate?: number | null; rate_to?: string | null }

/** Сколько единиц `to` стоит 1 единица `from` (в основных единицах, не копейках). */
export function rateOf(from: string, to: string, fx: FxRates | null | undefined): number | null {
  if (from === to) return 1
  const a = fx?.rates[from]
  const b = fx?.rates[to]
  return a && b ? b / a : null
}

export function convertMinor(minor: number, from: string, to: string, rate: number): number {
  return Math.round((minor / 10 ** currencyDigits(from)) * rate * 10 ** currencyDigits(to))
}

/** Сумма операции в основной валюте (минимальные единицы); null — курса нет. */
export function toMain(t: Priced, main: string, fx: FxRates | null | undefined): number | null {
  if (t.currency === main) return t.amount
  const rate = t.rate && t.rate_to === main ? t.rate : rateOf(t.currency, main, fx)
  return rate === null ? null : convertMinor(t.amount, t.currency, main, rate)
}

/** Поля курса для новой операции в валюте `currency` (null — курс не нужен или неизвестен). */
export function rateFields(currency: string, main: string, fx: FxRates | null | undefined): { rate: number | null; rate_to: string | null } {
  const rate = currency === main ? null : rateOf(currency, main, fx)
  return rate === null ? { rate: null, rate_to: null } : { rate: Number(rate.toPrecision(8)), rate_to: main }
}
