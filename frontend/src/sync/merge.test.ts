import { describe, expect, it } from 'vitest'

import { Hlc, compareHlc } from './hlc'
import { type Obj, applyPatch, merge } from './merge'

describe('часы HLC', () => {
  it('идут вперёд даже при одинаковом или отставшем времени', () => {
    let now = 1_000
    const c = new Hlc('aaaa', () => now)
    const a = c.tick()
    const b = c.tick() // то же мгновение — растёт счётчик
    now = 500 // системные часы отстали
    const d = c.tick()
    expect(compareHlc(a, b)).toBeLessThan(0)
    expect(compareHlc(b, d)).toBeLessThan(0)
  })

  it('догоняют чужие часы из будущего', () => {
    const mine = new Hlc('aaaa', () => 1_000)
    const theirs = new Hlc('bbbb', () => 9_000).tick()
    mine.receive(theirs)
    expect(compareHlc(mine.tick(), theirs)).toBeGreaterThan(0)
  })

  it('при равном времени и счётчике порядок задаёт устройство', () => {
    const a = new Hlc('aaaa', () => 1).tick()
    const b = new Hlc('bbbb', () => 1).tick()
    expect(compareHlc(a, b)).toBeLessThan(0)
    expect(compareHlc(b, a)).toBeGreaterThan(0)
    expect(compareHlc(a, a)).toBe(0)
  })
})

describe('слияние по полям', () => {
  const clockA = new Hlc('aaaa', () => 1_000)
  const clockB = new Hlc('bbbb', () => 2_000)
  const base: Obj = applyPatch(undefined, { id: 'x', type: 'account' }, { name: 'Карта', currency: 'RUB' }, clockA)

  it('каждое поле берёт более позднюю правку', () => {
    const phone = applyPatch(base, base, { name: 'Карта Сбер' }, clockA) // раньше
    const laptop = applyPatch(base, base, { name: 'Основная карта', currency: 'USD' }, clockB) // позже
    const later = applyPatch(phone, phone, { archived: true }, new Hlc('aaaa', () => 3_000))
    const m = merge(later, laptop)
    expect(m.data).toEqual({ name: 'Основная карта', currency: 'USD', archived: true })
    expect(merge(laptop, later)).toEqual(m) // порядок аргументов не важен
  })

  it('слияние с самим собой ничего не меняет', () => {
    expect(merge(base, base)).toEqual(base)
  })

  it('удаление — тоже поле: поздняя правка после удаления его не отменяет', () => {
    const deleted = applyPatch(base, base, { deleted: true }, clockA)
    const edited = applyPatch(base, base, { name: 'Новое имя' }, clockB)
    const m = merge(deleted, edited)
    expect(m.data.deleted).toBe(true)
    expect(m.data.name).toBe('Новое имя')
  })

  it('тип и id не меняются слиянием', () => {
    expect(() => merge(base, { ...base, id: 'y' })).toThrow()
  })
})
