// Свои категории: порядок, удаление только без операций, скрытые не предлагаются.
import { describe, expect, it } from 'vitest'

import { canDelete, moveCategory, visibleCategories } from './categories'
import type { Category, Txn } from './stats'

const c = (id: string, order: number, p: Partial<Category> = {}): Category => ({ id, name: id, kind: 'expense', icon: 'coffee', color: 'blue', order, ...p })

describe('категории', () => {
  it('сдвиг вверх и вниз меняет местами соседей того же вида; края не двигаются', () => {
    const list = [c('a', 0), c('b', 1), c('inc', 2, { kind: 'income' }), c('d', 3)]
    expect(moveCategory(list, 'd', -1)).toEqual([{ id: 'd', order: 1 }, { id: 'b', order: 3 }])
    expect(moveCategory(list, 'a', -1)).toEqual([])
    expect(moveCategory(list, 'd', 1)).toEqual([])
  })

  it('удалить можно только категорию без операций и платежей', () => {
    const txns = [{ id: 't', kind: 'expense', amount: 1, currency: 'RUB', account_id: 'x', category_id: 'used', date: '2026-12-01' }] as Txn[]
    expect(canDelete('used', txns, [])).toBe(false)
    expect(canDelete('pay', [], [{ category_id: 'pay' }])).toBe(false)
    expect(canDelete('free', txns, [])).toBe(true)
  })

  it('скрытые не показываются, кроме уже выбранной', () => {
    const list = [c('b', 1), c('a', 0), c('old', 2, { archived: true }), c('inc', 3, { kind: 'income' })]
    expect(visibleCategories(list, 'expense').map((x) => x.id)).toEqual(['a', 'b'])
    expect(visibleCategories(list, 'expense', 'old').map((x) => x.id)).toEqual(['a', 'b', 'old'])
  })
})
