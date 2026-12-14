import { describe, expect, it } from 'vitest'

import { parseTyped } from './calc'

describe('сумма в обычном поле (QA 2026-12-05, №3)', () => {
  it('обычные записи', () => {
    expect(parseTyped('1500', 2)).toBe(150000)
    expect(parseTyped('1 500', 2)).toBe(150000)
    expect(parseTyped('1 500,5', 2)).toBe(150050)
    expect(parseTyped('1500.50', 2)).toBe(150050)
    expect(parseTyped('0,99', 2)).toBe(99)
    expect(parseTyped('-200', 2)).toBe(-20000)
    expect(parseTyped('−200', 2)).toBe(-20000)
    expect(parseTyped('300 ₽', 2)).toBe(30000)
    expect(parseTyped('$300', 2)).toBe(30000)
    expect(parseTyped('300р', 2)).toBe(30000)
  })
  it('банковские форматы с разделителями тысяч', () => {
    expect(parseTyped('1.500,00', 2)).toBe(150000)
    expect(parseTyped('1,500.00', 2)).toBe(150000)
    expect(parseTyped('12,345,678', 2)).toBe(1234567800)
    expect(parseTyped('1.234.567', 2)).toBe(123456700)
    expect(parseTyped('1,500', 2)).toBe(150000)
    expect(parseTyped('1.500', 2)).toBe(150000)
    expect(parseTyped("1'500", 2)).toBe(150000)
  })
  it('валюты с 0 и 3 знаками', () => {
    expect(parseTyped('1,500', 3)).toBe(1500) // 1,500 динара = 1500 филсов
    expect(parseTyped('1500', 0)).toBe(1500)
    expect(parseTyped('1,500', 0)).toBe(1500)
    expect(parseTyped('1,5', 0)).toBe(null)
  })
  it('не сумма — null, а не что-то похожее', () => {
    for (const s of ['', '-', 'abc', '1e5', '1500abc', '100 рублей 50 копеек', '12,34,5', '1,2,3', '0,005', '1.500,00.5', '1,', ',5', '99999999999999999999', '1 2 3 4 5 6 7 8 9 0 1 2 3'])
      expect([s, parseTyped(s, 2)]).toEqual([s, null])
    expect(parseTyped('999999999999', 2)).toBe(99999999999900)
    expect(Number.isSafeInteger(parseTyped('999 999 999 999,99', 2))).toBe(true)
  })
})
