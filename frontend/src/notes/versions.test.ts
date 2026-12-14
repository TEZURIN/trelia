// История версий заметки: снимок текста перед новым сеансом правки (пауза ≥ 10 мин), не больше 30 на заметку,
// разница с текущим текстом — по строкам.
import { describe, expect, it } from 'vitest'

import { KEEP_VERSIONS, SESSION_MS, diffStats, lineDiff, shouldSnapshot, toPrune } from './versions'

const T = Date.parse('2026-12-02T12:00:00Z')

describe('версии заметки', () => {
  it('снимок — когда начинается новый сеанс правки и старый текст ещё не сохранён', () => {
    expect(shouldSnapshot(undefined, 'Кухня', T - SESSION_MS, T)).toBe(true)
    // Пишут подряд — не снимаем на каждое сохранение.
    expect(shouldSnapshot(undefined, 'Кухня', T - 60_000, T)).toBe(false)
    // Последняя версия уже с этим текстом — дубль не нужен.
    expect(shouldSnapshot({ text: 'Кухня', title: '' }, 'Кухня', T - SESSION_MS, T)).toBe(false)
    expect(shouldSnapshot({ text: 'Кухня', title: '' }, 'Кухня и ванная', T - SESSION_MS, T)).toBe(true)
    // Пустой текст хранить незачем.
    expect(shouldSnapshot(undefined, '   ', T - SESSION_MS, T)).toBe(false)
  })

  it('старше тридцатой — стираются', () => {
    const vs = Array.from({ length: KEEP_VERSIONS + 2 }, (_, i) => ({ id: `v${i}`, at: T - i * 1000 }))
    expect(toPrune(vs).map((v) => v.id)).toEqual([`v${KEEP_VERSIONS}`, `v${KEEP_VERSIONS + 1}`])
  })

  it('разница по строкам: что было, что стало', () => {
    expect(lineDiff('Кухня:\n- плитка\n- столешница', 'Кухня:\n- плитка белая\n- столешница\n- мойка')).toEqual([
      { op: 'same', text: 'Кухня:' },
      { op: 'del', text: '- плитка' },
      { op: 'add', text: '- плитка белая' },
      { op: 'same', text: '- столешница' },
      { op: 'add', text: '- мойка' },
    ])
    expect(diffStats(lineDiff('a\nb', 'a\nc\nd'))).toEqual({ add: 2, del: 1 })
  })
})
