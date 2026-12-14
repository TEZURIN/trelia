// Обучение на исправлениях (SPEC.md 2.4.1): категория — с первого раза, тип — со второго; свежее важнее старого.
import { describe, expect, it } from 'vitest'

import { DEFAULT_CATEGORIES } from '../money/palette'
import { type ParseHint, hintId, learn } from './hints'
import { type ParseCtx, parseQuick } from './parse'

const cat = (name: string) => DEFAULT_CATEGORIES.find((c) => c.name === name && c.kind === 'expense')!.id
const DAY = 864e5
const now = Date.parse('2026-12-01T10:00:00Z')
const base: ParseCtx = { today: '2026-12-01', mainCurrency: 'RUB', categories: DEFAULT_CATEGORIES, projects: [], hints: [], now }
/** Пользователь сохранил фразу с исправлением — подсказки обновились. */
function correct(hints: ParseHint[], text: string, final: { kind: ParseHint['value']; category_id?: string }, at = now): ParseHint[] {
  const p = parseQuick(text, { ...base, hints, now: at })
  const changed = learn(p, final as never, hints, at)
  return [...hints.filter((h) => !changed.some((c) => c.id === h.id)), ...changed]
}

describe('обучение быстрого ввода', () => {
  it('исправленная категория слова срабатывает в следующий раз и в другом падеже', () => {
    expect(parseQuick('шаурма 300', base).category_id).toBeUndefined()
    const hints = correct([], 'шаурма 300', { kind: 'expense', category_id: cat('Кафе') })
    expect(parseQuick('шаурма 250', { ...base, hints })).toMatchObject({ category_id: cat('Кафе'), categoryFrom: 'learned' })
    expect(parseQuick('шаурму 250', { ...base, hints }).category_id).toBe(cat('Кафе'))
  })

  it('выученная категория важнее встроенной', () => {
    expect(parseQuick('кофе 200', base).category_id).toBe(cat('Кафе'))
    const hints = correct([], 'кофе 200', { kind: 'expense', category_id: cat('Продукты') })
    expect(parseQuick('кофе 900', { ...base, hints }).category_id).toBe(cat('Продукты'))
  })

  it('тип меняется только после двух одинаковых исправлений', () => {
    expect(parseQuick('купить лампу 100', base).kind).toBe('expense')
    let hints = correct([], 'купить лампу 100', { kind: 'task' })
    expect(parseQuick('купить хлеб 60', { ...base, hints }).kind).toBe('expense')
    hints = correct(hints, 'купить хлеб 60', { kind: 'task' })
    expect(parseQuick('купить краску 900', { ...base, hints })).toMatchObject({ kind: 'task', kindFrom: 'learned', amount: 90000 })
  })

  it('исправление в другую сторону сбрасывает счётчик', () => {
    let hints = correct([], 'купить лампу 100', { kind: 'task' })
    hints = correct(hints, 'купить хлеб 60', { kind: 'note' })
    expect(hints.find((h) => h.kind === 'type')).toMatchObject({ value: 'note', hits: 1 })
  })

  it('свежие исправления важнее старых: из двух подсказок для фразы побеждает свежая', () => {
    let hints = correct([], 'шаурма 300', { kind: 'expense', category_id: cat('Кафе') }, now - 300 * DAY)
    hints = correct(hints, 'ланч 300', { kind: 'expense', category_id: cat('Продукты') }, now - DAY)
    expect(parseQuick('шаурма ланч 400', { ...base, hints }).category_id).toBe(cat('Продукты'))
  })

  it('давний выученный тип со временем перестаёт срабатывать', () => {
    let hints = correct([], 'купить лампу 100', { kind: 'task' }, now - 400 * DAY)
    hints = correct(hints, 'купить хлеб 60', { kind: 'task' }, now - 400 * DAY)
    expect(parseQuick('купить краску 900', { ...base, hints }).kind).toBe('expense')
  })

  it('id подсказки одинаков на всех устройствах', () => {
    expect(hintId('category', 'шаурм')).toBe(hintId('category', 'шаурм'))
    expect(hintId('category', 'шаурм')).not.toBe(hintId('type', 'шаурм'))
    expect(hintId('type', 'купит')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
