import { describe, expect, it } from 'vitest'

import { extractLinks, extractTags, renameLinks, titleKey } from './links'

describe('[[ссылки]] и #теги', () => {
  it('ссылки: просто, с псевдонимом, на заголовок; повторы — один раз', () => {
    const text = 'См. [[План ремонта]] и [[Кухня|кухню]], а ещё [[План ремонта#Смета]].\n[[ пустая ]] [[]]'
    expect(extractLinks(text)).toEqual(['План ремонта', 'Кухня', 'пустая'])
  })

  it('ссылки внутри кода не считаются', () => {
    expect(extractLinks('`[[не ссылка]]`\n```\n[[и это]]\n```\n[[а это — да]]')).toEqual(['а это — да'])
  })

  it('теги: кириллица, цифры, вложенные; заголовки Markdown и код — не теги', () => {
    const text = '# Заголовок\n#ремонт кухни #Дом/кухня, цена #2026 и e-mail a#b\n`#код`\nстрока #ремонт'
    expect(extractTags(text)).toEqual(['ремонт', 'дом/кухня', '2026'])
  })

  it('ключ названия: регистр и лишние пробелы не важны', () => {
    expect(titleKey('  План  Ремонта ')).toBe(titleKey('план ремонта'))
  })

  it('переименование обновляет все виды ссылок и не трогает похожие', () => {
    const text = '[[План]] [[план|он]] [[План#Смета]] [[План ремонта]]'
    expect(renameLinks(text, 'План', 'Смета кухни')).toBe('[[Смета кухни]] [[Смета кухни|он]] [[Смета кухни#Смета]] [[План ремонта]]')
  })
})

describe('вложения ![[…]] — не ссылки', () => {
  it('extractLinks и renameLinks их не трогают', async () => {
    const { extractLinks, renameLinks } = await import('./links')
    expect(extractLinks('Фото ![[план.jpg]] и [[План]]')).toEqual(['План'])
    expect(renameLinks('![[план.jpg]] [[план.jpg]]', 'план.jpg', 'x')).toBe('![[план.jpg]] [[x]]')
  })
})
