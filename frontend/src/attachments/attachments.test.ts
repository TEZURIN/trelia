// @vitest-environment happy-dom
// DOMPurify нужен DOM — этот файл в happy-dom.
import { describe, expect, it } from 'vitest'

import { renderMarkdown } from '../notes/render'
import { cleanName, embedOf, extractEmbeds, formatSize, isImage, uniqueName } from './model'

describe('имена и встраивание', () => {
  it('имя без символов, ломающих ![[…]], и без пути', () => {
    expect(cleanName('C:\\фото\\план [1]|#.jpg')).toBe('план _1___.jpg')
    expect(cleanName('  ')).toBe('файл')
  })

  it('уникальное имя в заметке', () => {
    expect(uniqueName('фото.jpg', [])).toBe('фото.jpg')
    expect(uniqueName('фото.jpg', ['Фото.JPG', 'фото (2).jpg'])).toBe('фото (3).jpg')
    expect(uniqueName('README', ['readme'])).toBe('README (2)')
  })

  it('![[…]] в тексте', () => {
    expect(extractEmbeds(`план ${embedOf('кухня.jpg')} и [[Заметка]] ![[смета.pdf|смета]]`)).toEqual(['кухня.jpg', 'смета.pdf'])
  })

  it('размеры по-русски', () => {
    expect(formatSize(900)).toBe('900 Б')
    expect(formatSize(1536)).toBe('1,5 КБ')
    expect(formatSize(12 * 1024 * 1024)).toBe('12 МБ')
  })

  it('SVG не показывается как картинка', () => {
    expect(isImage('image/jpeg')).toBe(true)
    expect(isImage('image/svg+xml')).toBe(false)
  })
})

describe('просмотр заметки с вложениями', () => {
  const resolve = () => undefined
  const embeds = (name: string) =>
    name === 'кухня.jpg'
      ? { id: 'a1', name, image: true, size: '1 МБ', w: 800, h: 600 }
      : name === 'смета.pdf'
        ? { id: 'a2', name, image: false, size: '200 КБ' }
        : undefined

  it('картинка — <img> без src с размерами, файл — плашка, нет вложения — пометка', () => {
    const html = renderMarkdown('![[кухня.jpg]]\n\n![[смета.pdf]]\n\n![[нет.png]]', resolve, embeds)
    expect(html).toContain('<img class="att-img" data-att="a1" alt="кухня.jpg" width="800" height="600">')
    expect(html).toMatch(/<a class="att-file" href="#" data-att="a2">смета\.pdf <span class="att-size">200 КБ<\/span><\/a>/)
    expect(html).toContain('нет.png — вложения нет')
  })

  it('![[…]] не превращается в ссылку на заметку', () => {
    expect(renderMarkdown('![[кухня.jpg]]', () => ({ kind: 'note', id: 'n1', title: 'кухня.jpg' }), embeds)).not.toContain('wikilink')
  })

  it('имя с HTML экранируется', () => {
    const html = renderMarkdown('![[<img src=x onerror=alert(1)>.png]]', resolve, (name) => ({ id: 'x"><script>', name, image: true, size: '' }))
    // Внутри значений атрибутов «<» остаётся буквально — важно, что элементов и обработчиков не появилось.
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelectorAll('script').length).toBe(0)
    expect([...doc.querySelectorAll('*')].some((el) => el.hasAttribute('onerror'))).toBe(false)
    expect(doc.querySelectorAll('img').length).toBe(1)
  })
})
