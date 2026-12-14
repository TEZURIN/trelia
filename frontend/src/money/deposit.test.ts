import { describe, expect, it } from 'vitest'

import { depositTerms, estimateDeposit, grow } from './deposit'

describe('вклады', () => {
  it('без капитализации — простые проценты по дням', () => {
    // 100 000 ₽ под 12 % на 365 дней — 112 000 ₽.
    expect(grow(10_000_000, { rate: 12, opened: '2026-01-01', until: '2027-01-01', capitalization: 'none' }, '2027-01-01')).toBeCloseTo(11_200_000, 0)
  })

  it('с ежемесячной капитализацией — сложные: 12 месяцев под 12 % = ×1,01¹²', () => {
    expect(grow(10_000_000, { rate: 12, opened: '2026-01-31', until: null, capitalization: 'monthly' }, '2027-01-31')).toBeCloseTo(10_000_000 * 1.01 ** 12, 0)
  })

  it('после конца срока проценты не растут; до открытия — ничего', () => {
    const t = { rate: 10, opened: '2026-06-01', until: '2026-12-01', capitalization: 'none' as const }
    expect(grow(1000_00, t, '2027-06-01')).toBe(grow(1000_00, t, '2026-12-01'))
    expect(grow(1000_00, t, '2026-05-01')).toBe(1000_00)
  })

  it('оценка: набежало, к концу срока, в месяц', () => {
    const e = estimateDeposit(10_000_000, { rate: 12, opened: '2026-06-03', until: '2027-06-03', capitalization: 'none' }, '2026-12-03')
    expect(e.earned).toBe(Math.round((10_000_000 * 0.12 * 183) / 365))
    expect(e.atEnd).toEqual({ date: '2027-06-03', total: 11_200_000, interest: 1_200_000 })
    expect(e.perMonth).toBe(100_000)
    expect(e.closed).toBe(false)
    expect(estimateDeposit(10_000_000, { rate: 12, opened: '2025-01-01', until: '2026-01-01', capitalization: 'none' }, '2026-12-03').closed).toBe(true)
  })

  it('условия — только у вклада со ставкой и датой открытия', () => {
    expect(depositTerms({ kind: 'card', rate: 10, opened: '2026-01-01' })).toBeNull()
    expect(depositTerms({ kind: 'deposit', rate: 0, opened: '2026-01-01' })).toBeNull()
    expect(depositTerms({ kind: 'deposit', rate: 15, opened: '2026-01-01' })).toEqual({ rate: 15, opened: '2026-01-01', until: null, capitalization: 'monthly' })
  })
})
