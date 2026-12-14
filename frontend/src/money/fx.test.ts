// Курсы (SPEC.md 5.6): пересчёт в основную валюту — курсом из операции, если он есть, иначе текущим.
import { describe, expect, it } from 'vitest'

import { type FxRates, convertMinor, rateFields, rateOf, toMain } from './fx'

// «Единиц за 1 USD», как отдаёт сервер.
const fx: FxRates = { date: '2026-12-01', base: 'USD', rates: { USD: 1, RUB: 80, EUR: 0.8, JPY: 160, KWD: 0.3 }, sources: ['ЦБ РФ'] }

describe('курсы', () => {
  it('курс между любыми двумя валютами через доллар', () => {
    expect(rateOf('USD', 'RUB', fx)).toBe(80)
    expect(rateOf('EUR', 'RUB', fx)).toBe(100)
    expect(rateOf('RUB', 'RUB', fx)).toBe(1)
    expect(rateOf('XYZ', 'RUB', fx)).toBeNull()
    expect(rateOf('USD', 'RUB', null)).toBeNull()
  })

  it('пересчёт в минимальных единицах с разным числом знаков', () => {
    expect(convertMinor(1250, 'USD', 'RUB', 80)).toBe(100000) // $12.50 → 1000.00 ₽
    expect(convertMinor(1000, 'JPY', 'RUB', 0.5)).toBe(50000) // ¥1000 (без копеек) → 500 ₽
    expect(convertMinor(100000, 'RUB', 'KWD', 0.00375)).toBe(3750) // 1000 ₽ → 3.750 KWD (3 знака)
  })

  it('операция в основной валюте — как есть; с сохранённым курсом — по нему; иначе — по текущему', () => {
    expect(toMain({ amount: 5000, currency: 'RUB' }, 'RUB', fx)).toBe(5000)
    expect(toMain({ amount: 1000, currency: 'USD', rate: 90, rate_to: 'RUB' }, 'RUB', fx)).toBe(90000)
    expect(toMain({ amount: 1000, currency: 'USD' }, 'RUB', fx)).toBe(80000)
    // Курс сохранён к другой основной валюте (её сменили) — берём текущий.
    expect(toMain({ amount: 1000, currency: 'USD', rate: 0.9, rate_to: 'EUR' }, 'RUB', fx)).toBe(80000)
    expect(toMain({ amount: 1000, currency: 'XYZ' }, 'RUB', fx)).toBeNull()
  })

  it('поля курса для новой операции', () => {
    expect(rateFields('USD', 'RUB', fx)).toEqual({ rate: 80, rate_to: 'RUB' })
    expect(rateFields('RUB', 'RUB', fx)).toEqual({ rate: null, rate_to: null })
    expect(rateFields('XYZ', 'RUB', fx)).toEqual({ rate: null, rate_to: null })
  })
})
