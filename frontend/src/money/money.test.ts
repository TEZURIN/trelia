import { describe, expect, it } from 'vitest'

import { evalAmount, keypad } from './calc'
import { currencyDigits, formatMoney } from './currency'
import { type FxRates, toMain } from './fx'
import { type Account, type Txn, accountBalances, categoryTotals, periodRange, shiftPeriod } from './stats'

const nbsp = (s: string) => s.replace(/[  ]/g, ' ')

describe('валюты', () => {
  it('знаков после запятой — по ISO 4217', () => {
    expect(currencyDigits('RUB')).toBe(2)
    expect(currencyDigits('JPY')).toBe(0)
    expect(currencyDigits('BHD')).toBe(3)
  })

  it('суммы в минимальных единицах показываются по-русски, копейки — только если есть', () => {
    expect(nbsp(formatMoney(124000, 'RUB'))).toBe('1 240 ₽')
    expect(nbsp(formatMoney(124050, 'RUB'))).toBe('1 240,50 ₽')
    expect(nbsp(formatMoney(-30000, 'RUB'))).toBe('-300 ₽')
    expect(nbsp(formatMoney(1500, 'JPY'))).toBe('1 500 ¥')
    expect(nbsp(formatMoney(30000, 'USD'))).toBe('300 $')
  })
})

describe('клавиатура-калькулятор', () => {
  it('складывает и вычитает, понимает запятую и точку', () => {
    expect(evalAmount('250+120', 2)).toBe(37000)
    expect(evalAmount('1000-99,5', 2)).toBe(90050)
    expect(evalAmount('12.34', 2)).toBe(1234)
    expect(evalAmount('7', 0)).toBe(7)
  })

  it('пустое, отрицательное или ноль — не сумма', () => {
    expect(evalAmount('', 2)).toBeNull()
    expect(evalAmount('100-200', 2)).toBeNull()
    expect(evalAmount('0', 2)).toBeNull()
    expect(evalAmount('100+', 2)).toBe(10000) // висящий знак игнорируется
  })

  it('ввод: не даёт лишних знаков после запятой, двойных операций и ведущих нулей', () => {
    const type = (keys: string, digits = 2) => [...keys].reduce((e, k) => keypad(e, k, digits), '')
    expect(type('12,345')).toBe('12,34')
    expect(type('12,5,')).toBe('12,5')
    expect(type('5+-3')).toBe('5-3')
    expect(type('+5')).toBe('5')
    expect(type('007')).toBe('7')
    expect(type('1,5', 0)).toBe('15')
    expect(type('12⌫')).toBe('1')
    expect(type(',5')).toBe('0,5')
  })
})

describe('счета и отчёты', () => {
  const card: Account = { id: 'card', name: 'Карта', currency: 'RUB', initial: 100_000 }
  const usd: Account = { id: 'usd', name: 'Валютный', currency: 'USD', initial: 0 }
  const txns: Txn[] = [
    { id: '1', kind: 'expense', amount: 25_000, currency: 'RUB', account_id: 'card', category_id: 'cafe', date: '2026-12-01' },
    { id: '2', kind: 'income', amount: 500_000, currency: 'RUB', account_id: 'card', category_id: 'salary', date: '2026-12-05' },
    { id: '3', kind: 'transfer', amount: 90_000, currency: 'RUB', account_id: 'card', to_account_id: 'usd', to_amount: 1_000, date: '2026-12-06' },
    { id: '4', kind: 'expense', amount: 60_000, currency: 'RUB', account_id: 'card', category_id: 'food', date: '2026-12-07' },
    { id: '5', kind: 'expense', amount: 10_000, currency: 'RUB', account_id: 'card', category_id: 'cafe', date: '2026-11-30' },
    { id: '6', kind: 'expense', amount: 500, currency: 'USD', account_id: 'usd', category_id: 'cafe', date: '2026-12-08' },
  ]

  it('баланс: начальный + доходы − расходы ± переводы в валюте счёта', () => {
    const b = accountBalances([card, usd], txns)
    expect(b.get('card')).toBe(100_000 - 25_000 + 500_000 - 90_000 - 60_000 - 10_000)
    expect(b.get('usd')).toBe(1_000 - 500)
  })

  it('расходы по категориям за период в основной валюте (другие — по курсу), крупные первыми', () => {
    const dec = periodRange('month', '2026-12-15')
    const fx: FxRates = { date: '2026-12-01', base: 'USD', rates: { USD: 1, RUB: 80 }, sources: [] }
    // $5 по 80 = 400 ₽: «Кафе» 250 + 400 = 650 ₽ обгоняет «Продукты» 600 ₽.
    expect(categoryTotals(txns, dec, 'expense', (t) => toMain(t, 'RUB', fx))).toEqual({
      totals: [
        { category_id: 'cafe', sum: 65_000 },
        { category_id: 'food', sum: 60_000 },
      ],
      missing: [],
    })
    // Курса нет — операция не входит, валюта названа.
    expect(categoryTotals(txns, dec, 'expense', (t) => toMain(t, 'RUB', null))).toEqual({
      totals: [
        { category_id: 'food', sum: 60_000 },
        { category_id: 'cafe', sum: 25_000 },
      ],
      missing: ['USD'],
    })
  })

  it('периоды: неделя с понедельника, месяц, год; листаются назад и вперёд', () => {
    expect(periodRange('day', '2026-12-01')).toMatchObject({ from: '2026-12-01', to: '2026-12-01' })
    expect(periodRange('week', '2026-12-03')).toMatchObject({ from: '2026-11-30', to: '2026-12-06' }) // чт → пн..вс
    expect(periodRange('month', '2026-02-10')).toMatchObject({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodRange('year', '2026-06-01')).toMatchObject({ from: '2026-01-01', to: '2026-12-31' })
    expect(shiftPeriod('month', '2026-01-31', -1)).toBe('2025-12-31')
    expect(shiftPeriod('month', '2026-03-31', -1)).toBe('2026-02-28')
    expect(shiftPeriod('week', '2026-12-03', 1)).toBe('2026-12-10')
    expect(periodRange('month', '2026-12-15').label).toBe('Декабрь 2026')
    expect(periodRange('week', '2026-12-03').label).toBe('30 нояб. – 6 дек.')
  })
})

describe('средние траты по категориям', () => {
  const t = (date: string, category_id: string, amount: number, kind: 'expense' | 'income' = 'expense') =>
    ({ id: `${date}${category_id}${amount}`, kind, amount, currency: 'RUB', account_id: 'a', category_id, date }) as Txn
  const id = (x: Txn) => x.amount

  it('полные месяцы до текущего, не раньше первой операции; пустой месяц — ноль', async () => {
    const { categoryAverages } = await import('./stats')
    const txns = [t('2026-09-10', 'кафе', 3000), t('2026-10-05', 'кафе', 6000), t('2026-10-20', 'дом', 9000), t('2026-12-01', 'кафе', 99999), t('2026-11-15', 'зп', 50000, 'income')]
    const r = categoryAverages(txns, '2026-12-03', 'expense', id)
    expect(r.months).toBe(3) // сентябрь, октябрь, ноябрь; декабрь — текущий, не входит
    expect(r.avg.get('кафе')).toBe(3000) // (3000 + 6000 + 0) / 3
    expect(r.avg.get('дом')).toBe(3000)
  })

  it('не больше 6 месяцев; нет истории — пусто', async () => {
    const { categoryAverages } = await import('./stats')
    expect(categoryAverages([t('2025-01-01', 'кафе', 1200)], '2026-12-03', 'expense', id).months).toBe(6)
    expect(categoryAverages([t('2026-12-01', 'кафе', 1200)], '2026-12-03', 'expense', id)).toEqual({ months: 0, avg: new Map() })
  })
})
