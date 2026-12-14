import { describe, expect, it } from 'vitest'

import { sharedBody, sharedTask } from './inbox'

const s = (title: string, text: string, url: string) => ({ title, text, url })

describe('«Поделиться»: что пришло', () => {
  it('ссылка не повторяется, если она уже в тексте (так делает Android)', () => {
    expect(sharedBody(s('', 'Смотри https://example.com/a', 'https://example.com/a'))).toBe('Смотри https://example.com/a')
    expect(sharedBody(s('', 'Смотри', 'https://example.com/a'))).toBe('Смотри\nhttps://example.com/a')
    expect(sharedBody(s('', '', 'https://example.com/a'))).toBe('https://example.com/a')
  })

  it('задача: присланный заголовок, иначе первая строка не-ссылка; остальное — в описание', () => {
    expect(sharedTask(s('Статья про PWA', '', 'https://example.com/pwa'))).toEqual({ title: 'Статья про PWA', note_md: 'https://example.com/pwa' })
    expect(sharedTask(s('', 'https://example.com/x\nКупить фильтр\nмодель 42', ''))).toEqual({ title: 'Купить фильтр', note_md: 'https://example.com/x\nмодель 42' })
    expect(sharedTask(s('', '', 'https://example.com/only'))).toEqual({ title: 'https://example.com/only', note_md: '' })
    expect(sharedTask(s('', '', ''))).toEqual({ title: 'Без названия', note_md: '' })
  })

  it('длинный заголовок обрезается с многоточием', () => {
    const t = sharedTask(s('', 'а'.repeat(300), '')).title
    expect(t).toHaveLength(120)
    expect(t.endsWith('…')).toBe(true)
  })
})
