import { describe, expect, it } from 'vitest'

import { Hlc } from '../sync/hlc'
import { applyPatch, merge } from '../sync/merge'
import { docFromState, editText, mergeStates, newState, textOf } from './ydoc'

describe('текст заметки — документ Yjs', () => {
  it('одновременные правки на двух устройствах сохраняются обе, в любом порядке слияния', () => {
    const base = newState('Купить:\n')
    const phone = editText(base, (t) => t.insert(t.length, '- хлеб\n'))
    const laptop = editText(base, (t) => t.insert(0, '# Список\n'))
    const ab = mergeStates(phone, laptop)
    const ba = mergeStates(laptop, phone)
    expect(textOf(ab)).toBe('# Список\nКупить:\n- хлеб\n')
    expect(textOf(ba)).toBe(textOf(ab))
    expect(textOf(mergeStates(ab, phone))).toBe(textOf(ab)) // повторное слияние ничего не ломает
    expect(docFromState(ab).getText('body').toString()).toBe(textOf(ab))
  })

  it('слияние объектов-заметок сливает текст, а не выбирает одну версию; производный text обновляется', () => {
    const a = new Hlc('aaaa', () => 1_000)
    const b = new Hlc('bbbb', () => 2_000)
    const base = newState('Привет')
    const note = applyPatch(undefined, { id: 'n', type: 'note' }, { title: 'Заметка', body_y: base, text: 'Привет' }, a)
    const s1 = editText(base, (t) => t.insert(t.length, ', мир'))
    const s2 = editText(base, (t) => t.insert(0, 'Ну, '))
    const phone = applyPatch(note, note, { body_y: s1, text: textOf(s1) }, a)
    const laptop = applyPatch(note, note, { body_y: s2, text: textOf(s2), title: 'Новое имя' }, b)
    const m = merge(phone, laptop)
    expect(textOf(m.data.body_y as string)).toBe('Ну, Привет, мир')
    expect(m.data.text).toBe('Ну, Привет, мир')
    expect(m.data.title).toBe('Новое имя')
    expect(textOf(merge(laptop, phone).data.body_y as string)).toBe('Ну, Привет, мир')
  })
})
