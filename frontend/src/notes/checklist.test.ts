// @vitest-environment happy-dom
// «Сделать задачей» из пункта чек-листа (SPEC.md 2.2): задача с датой и тегами из текста пункта,
// а сам пункт в заметке становится [[ссылкой]] на задачу.
import { describe, expect, it } from 'vitest'

import { checkChanges, itemToTask, linkItem, setItemDone } from './checklist'
import { renderMarkdown, toggleItem } from './render'

const ctx = { today: '2026-12-01' }

describe('пункт чек-листа → задача', () => {
  it('забирает дату, приоритет и теги, снимает разметку', () => {
    expect(itemToTask('купить **плитку** завтра !2 #ремонт', ctx)).toMatchObject({ title: 'Купить плитку', due_date: '2026-12-02', priority: 2, tags: ['ремонт'] })
  })

  it('[[ссылка]] в пункте становится просто текстом', () => {
    expect(itemToTask('позвонить [[Иван Петров|Ивану]]', ctx).title).toBe('Позвонить Ивану')
  })

  it('число в пункте остаётся в названии — это не трата', () => {
    const t = itemToTask('заказать 3 мешка штукатурки', ctx)
    expect(t.title).toBe('Заказать 3 мешка штукатурки')
    expect(t).not.toHaveProperty('amount')
  })

  it('пункт в заметке превращается в ссылку на задачу, теги остаются', () => {
    const text = 'Кухня:\n- [x] замер\n- [ ] купить **плитку** завтра !2 #ремонт\n- [ ] столешница'
    expect(linkItem(text, 'купить **плитку** завтра !2 #ремонт', 'Купить плитку', ['ремонт'])).toBe('Кухня:\n- [x] замер\n- [ ] [[Купить плитку]] #ремонт\n- [ ] столешница')
  })

  it('отступ и маркер пункта сохраняются; не найден — null', () => {
    expect(linkItem('  * [ ] столешница', 'столешница', 'Столешница', [])).toBe('  * [ ] [[Столешница]]')
    expect(linkItem('- [x] столешница', 'столешница', 'Столешница', [])).toBeNull()
  })

  it('задача выполнена — пункт со ссылкой на неё отмечается; вернули — снимается', () => {
    const text = 'Кухня:\n- [ ] [[Купить плитку]] #ремонт\n  * [ ] [[купить  плитку|плитка]]\n- [ ] [[Купить плитку 2]]\n- [ ] купить плитку'
    expect(setItemDone(text, 'Купить плитку', true)).toBe('Кухня:\n- [x] [[Купить плитку]] #ремонт\n  * [x] [[купить  плитку|плитка]]\n- [ ] [[Купить плитку 2]]\n- [ ] купить плитку')
    expect(setItemDone('- [x] [[Купить плитку]]\n- [X] [[Купить плитку]] #ремонт', 'Купить плитку', false)).toBe('- [ ] [[Купить плитку]]\n- [ ] [[Купить плитку]] #ремонт')
  })

  it('нечего менять — null (пункт уже в нужном состоянии, ссылки нет, ссылка не в начале пункта)', () => {
    expect(setItemDone('- [x] [[Купить плитку]]', 'Купить плитку', true)).toBeNull()
    expect(setItemDone('- [ ] позвонить про [[Купить плитку]]', 'Купить плитку', true)).toBeNull()
    expect(setItemDone('[[Купить плитку]]', 'Купить плитку', true)).toBeNull()
  })

  it('галочка в просмотре: n-й пункт по порядку, код пропускается, цитаты и нумерованные — считаются', () => {
    const text = '- [ ] a\n  - [x] вложенный\n```\n- [ ] в коде\n```\n1. [ ] номер\n> - [X] цитата\n- просто пункт'
    expect(toggleItem(text, 0)).toBe(text.replace('- [ ] a', '- [x] a'))
    expect(toggleItem(text, 1)).toBe(text.replace('- [x] вложенный', '- [ ] вложенный'))
    expect(toggleItem(text, 2)).toBe(text.replace('1. [ ] номер', '1. [x] номер'))
    expect(toggleItem(text, 3)).toBe(text.replace('> - [X] цитата', '> - [ ] цитата'))
    expect(toggleItem(text, 4)).toBeNull()
  })

  it('галочку поставили или сняли у пункта-задачи — что сделать с задачами', () => {
    const before = '- [ ] [[Купить плитку]] #ремонт\n- [x] [[Замер]]\n- [ ] столешница\n- [ ] [[Позвонить]]'
    const after = '- [x] [[Купить плитку]] #ремонт\n- [ ] [[Замер]]\n- [x] столешница\n- [ ] [[Позвонить]]\n- [x] [[Новая]]'
    expect(checkChanges(before, after)).toEqual([
      { title: 'Купить плитку', done: true },
      { title: 'Замер', done: false },
    ])
    // Тот же пункт дважды: снят один из двух — задача ещё выполнена.
    expect(checkChanges('- [x] [[A]]\n- [x] [[A]]', '- [x] [[A]]\n- [ ] [[A]]')).toEqual([])
    expect(checkChanges(before, before)).toEqual([])
  })
})


describe('галочки просмотра = пункты текста (QA 2026-12-05, №4)', () => {
  const cases: [string, string, string][] = [
    ['пустой пункт перед настоящим', '- [ ]\n- [ ] два', '- [x] два'],
    ['без пробела после ]', '- [x]раз\n- [ ] два', '- [x] два'],
    ['код с отступом 4 пробела', 'текст\n\n    - [ ] в коде\n\n- [ ] настоящий', '- [x] настоящий'],
    ['HTML-комментарий', '<!--\n- [ ] скрыт\n-->\n\n- [ ] настоящий', '- [x] настоящий'],
    ['тот же текст в коде выше', '```\n- [ ] дубль\n```\n- [ ] дубль', '```\n- [ ] дубль\n```\n- [x] дубль'],
    ['вложенный после родителя с тем же текстом', '- [ ] a\n  - [ ] a', '- [ ] a\n  - [x] a'],
  ]
  for (const [name, text, want] of cases) {
    it(name, () => {
      const boxes = (renderMarkdown(text, () => undefined).match(/data-check="/g) ?? []).length
      // последняя галочка просмотра переключает последний настоящий пункт
      expect(toggleItem(text, boxes - 1)).toContain(want)
      expect(toggleItem(text, boxes)).toBeNull()
    })
  }
})

describe('пункт-задача в коде или комментарии не трогает задачу (QA 2026-12-05, №4)', () => {
  it('setItemDone не меняет пример в коде', () => {
    const text = '```\n- [ ] [[Купить плитку]]\n```\n- [ ] [[Купить плитку]]'
    expect(setItemDone(text, 'Купить плитку', true)).toBe('```\n- [ ] [[Купить плитку]]\n```\n- [x] [[Купить плитку]]')
  })
  it('checkChanges не видит отметку в коде и в комментарии', () => {
    const before = '- [ ] [[Плитка]]\n```\n- [ ] [[Плитка]]\n```'
    expect(checkChanges(before, before.replace('```\n- [ ]', '```\n- [x]'))).toEqual([])
    const c = '- [ ] [[Плитка]]\n<!--\n- [ ] [[Плитка]]\n-->'
    expect(checkChanges(c, c.replace('<!--\n- [ ]', '<!--\n- [x]'))).toEqual([])
    expect(checkChanges(c, c.replace(/^- \[ \]/, '- [x]'))).toEqual([{ title: 'Плитка', done: true }])
  })
})

describe('галочки просмотра подписаны текстом пункта (QA 2026-12-05, №11)', () => {
  it('у каждой галочки — своё имя, у вложенной — своё', () => {
    const html = renderMarkdown('- [ ] Купить **плитку**\n  - [x] [[Цемент|цемент]] М500', () => undefined)
    expect(html).toContain('aria-label="Купить плитку"')
    expect(html).toContain('aria-label="цемент М500"')
    expect((html.match(/aria-label=/g) ?? []).length).toBe(2)
  })
})
