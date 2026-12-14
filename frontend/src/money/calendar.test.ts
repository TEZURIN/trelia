import { describe, expect, it } from 'vitest'

import { calendarMonth, levelBins, levelOf, shortAmount } from './calendar'
import type { Txn } from './stats'

const tx = (date: string, amount: number, kind: Txn['kind'] = 'expense', currency = 'RUB'): Txn => ({
  id: `${date}-${amount}-${kind}`,
  kind,
  amount,
  currency,
  account_id: 'a',
  date,
})
const rub = (t: Txn) => (t.currency === 'RUB' ? t.amount : null)

describe('календарь трат', () => {
  it('декабрь 2026: начинается со вторника, 5 недель, итоги недель', () => {
    const m = calendarMonth({
      anchor: '2026-12-17',
      today: '2026-12-17',
      txns: [tx('2026-12-01', 50000), tx('2026-12-07', 10000), tx('2026-12-07', 5000), tx('2026-12-17', 1000), tx('2026-12-20', 99900)],
      value: rub,
      payments: [],
    })
    expect(m.weeks).toHaveLength(5)
    expect(m.weeks[0].days[0]).toBeNull()
    expect(m.weeks[0].days[1]?.day).toBe(1)
    expect(m.weeks[0].spent).toBe(50000)
    expect(m.weeks[1].days[0]?.spent).toBe(15000) // 7-е — понедельник, две операции
    expect(m.weeks[4].days.slice(4)).toEqual([null, null, null]) // 31-е — четверг
    // будущее не считается, даже если операция записана заранее
    expect(m.weeks[3].days[6]?.future).toBe(true)
    expect(m.spent).toBe(66000)
    expect(m.perDay).toBe(Math.round(66000 / 17))
    // прошедшие дни 1–16 (сегодня не считается), траты были 1-го и 7-го
    expect(m.zeroOf).toBe(16)
    expect(m.zeroDays).toBe(14)
  })

  it('дни до первой траты не считаются «без трат»', () => {
    const m = calendarMonth({ anchor: '2026-12-10', today: '2026-12-10', txns: [tx('2026-12-08', 300)], value: rub, payments: [] })
    expect(m.zeroOf).toBe(2) // 8-е и 9-е; без трат — только 9-е
    expect(m.zeroDays).toBe(1)
    const d5 = m.weeks.flatMap((w) => w.days).find((d) => d?.day === 5)
    expect(d5?.before).toBe(true)
  })

  it('доходы, переводы и операции без курса в сумму не входят', () => {
    const m = calendarMonth({
      anchor: '2026-12-02',
      today: '2026-12-02',
      txns: [tx('2026-12-01', 700), tx('2026-12-01', 5000, 'income'), tx('2026-12-01', 400, 'transfer'), tx('2026-12-01', 900, 'expense', 'XXX')],
      value: rub,
      payments: [],
    })
    expect(m.spent).toBe(700)
  })

  it('шкала — квинтили, 0 — без трат', () => {
    const bins = levelBins([100, 200, 300, 400, 500, 0])
    expect(bins).toEqual([200, 300, 400, 500])
    expect([0, 100, 200, 250, 450, 9999].map((v) => levelOf(v, bins))).toEqual([0, 1, 1, 2, 4, 5])
    expect(levelBins([])).toEqual([])
    expect(levelOf(300, [])).toBe(1)
  })

  it('платежи попадают в свои дни', () => {
    const task = { id: 't', title: 'Аренда' } as never
    const m = calendarMonth({
      anchor: '2026-12-01',
      today: '2026-12-01',
      txns: [],
      value: rub,
      payments: [
        { task, date: '2026-12-25', amount: 3500000 },
        { task, date: '2027-01-25', amount: 3500000 },
      ],
    })
    const days = m.weeks.flatMap((w) => w.days)
    expect(days.find((d) => d?.day === 25)?.payments).toHaveLength(1)
    expect(days.filter((d) => d?.payments.length)).toHaveLength(1)
  })

  it('короткие суммы', () => {
    expect(shortAmount(64000, 'RUB')).toBe('640')
    expect(shortAmount(120000, 'RUB')).toBe('1,2к')
    expect(shortAmount(100000, 'RUB')).toBe('1к')
    expect(shortAmount(1180000, 'RUB')).toBe('12к')
    expect(shortAmount(130000000, 'RUB')).toBe('1,3м')
    expect(shortAmount(1500, 'JPY')).toBe('1,5к')
  })
})
