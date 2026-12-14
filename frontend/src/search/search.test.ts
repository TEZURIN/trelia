import { beforeEach, describe, expect, it } from 'vitest'

import { buildDocs, excerpt, highlight, matchTags, plainText, resetIndex, search, syncIndex } from './index'
import { normalizeTerm, stemRu } from './stem'

describe('stemRu', () => {
  it('сводит формы слова к одной основе', () => {
    const same = (...words: string[]) => expect(new Set(words.map(stemRu)).size, words.join(', ')).toBe(1)
    same('ремонт', 'ремонта', 'ремонту', 'ремонтом', 'ремонте', 'ремонты', 'ремонтов', 'ремонтами')
    same('красивый', 'красивая', 'красивые', 'красивого', 'красивыми')
    same('молоко', 'молока', 'молоку', 'молоком')
    same('квартира', 'квартиры', 'квартире', 'квартиру', 'квартирой')
    same('купить', 'купил', 'купила', 'купили')
    same('бегать', 'бегали', 'бегает')
  })

  it('совпадает с эталоном Snowball', () => {
    expect(stemRu('ремонтами')).toBe('ремонт')
    expect(stemRu('красивые')).toBe('красив')
    expect(stemRu('лошадью')).toBe('лошад')
    expect(stemRu('писавшись')).toBe('писа')
    expect(stemRu('гадость')).toBe('гадост')
    expect(stemRu('известность')).toBe('известн')
    expect(stemRu('длиннейший')).toBe('длин')
  })

  it('нормализация: регистр, «ё», короткие и латинские слова не режутся', () => {
    expect(normalizeTerm('Ёлка')).toBe(normalizeTerm('елки'))
    expect(normalizeTerm('дом')).toBe('дом')
    expect(normalizeTerm('Coffee')).toBe('coffee')
    expect(normalizeTerm('2026')).toBe('2026')
  })
})

const rows = [
  { id: 'n1', type: 'note', data: { title: 'Ремонт кухни', text: '# План\n- [ ] купить плитку\n- позвонить [[Мастер Иван]]', tags: ['ремонт'] } },
  { id: 'n2', type: 'note', data: { title: 'Рецепты', text: 'Борщ на говядине. Сметана обязательно.' } },
  { id: 'n3', type: 'note', data: { title: 'Удалённая про ремонт', text: '', deleted: true } },
  { id: 'p1', type: 'project', data: { name: 'Дача' } },
  { id: 'c1', type: 'category', data: { name: 'Кафе' } },
  { id: 'a1', type: 'account', data: { name: 'Карта' } },
  { id: 't1', type: 'task', data: { title: 'Купить краску', project_id: 'p1', note_md: 'Белую, для забора', priority: 4 } },
  { id: 't2', type: 'task', data: { title: 'Купить ремонтный набор', done_at: '2026-12-01', priority: 4 } },
  { id: 'x1', type: 'txn', data: { kind: 'expense', amount: 25000, currency: 'RUB', category_id: 'c1', account_id: 'a1', comment: 'Кофе с Машей', date: '2026-12-01' } },
  { id: 'x2', type: 'txn', data: { kind: 'expense', amount: 1050, currency: 'USD', category_id: 'c1', account_id: 'a1', date: '2026-12-01', tags: ['поездка'] } },
]

describe('индекс', () => {
  beforeEach(() => resetIndex())
  const ids = (q: string, kind?: 'task' | 'note' | 'txn') => search(syncIndex(buildDocs(rows)), q, kind).map((h) => h.id)

  it('ищет по формам слова, по началу слова и без учёта «ё»', () => {
    expect(ids('ремонтом')).toContain('n1')
    expect(ids('борща')).toEqual(['n2'])
    expect(ids('сметаной')).toEqual(['n2'])
    expect(ids('говяд')).toEqual(['n2'])
    expect(ids('плитки')).toEqual(['n1'])
  })

  it('удалённые объекты не находятся', () => {
    expect(ids('удалённая')).toEqual([])
  })

  it('все слова запроса должны найтись', () => {
    expect(ids('купить краску')).toEqual(['t1'])
    expect(ids('купить')).toEqual(expect.arrayContaining(['t1', 't2', 'n1']))
  })

  it('задачу находит по описанию и проекту, операцию — по категории, счёту и сумме', () => {
    expect(ids('забора')).toEqual(['t1'])
    expect(ids('дача')).toEqual(['t1'])
    expect(ids('кафе')).toEqual(expect.arrayContaining(['x1', 'x2']))
    expect(ids('карта')).toEqual(expect.arrayContaining(['x1', 'x2']))
    expect(ids('250')).toEqual(['x1'])
    expect(ids('10.5')).toEqual(['x2'])
    expect(ids('поездка')).toEqual(['x2'])
  })

  it('фильтр по разделу', () => {
    expect(ids('купить', 'task').sort()).toEqual(['t1', 't2'])
    expect(ids('купить', 'note')).toEqual(['n1'])
  })

  it('выполненная задача ниже открытой', () => {
    const order = ids('купить', 'task')
    expect(order.indexOf('t1')).toBeLessThan(order.indexOf('t2'))
  })

  it('сверка: правка, удаление, новый объект', () => {
    syncIndex(buildDocs(rows))
    const next = rows
      .filter((r) => r.id !== 'n2')
      .map((r) => (r.id === 't1' ? { ...r, data: { ...r.data, title: 'Покрасить забор' } } : r))
      .concat([{ id: 'n4', type: 'note', data: { title: 'Борщ по-новому', text: '' } }])
    const index = syncIndex(buildDocs(next))
    expect(search(index, 'краску').map((h) => h.id)).toEqual([])
    expect(search(index, 'покрасить').map((h) => h.id)).toEqual(['t1'])
    expect(search(index, 'борщ').map((h) => h.id)).toEqual(['n4'])
  })
})

describe('подсветка и отрывок', () => {
  const terms = (q: string) => {
    resetIndex()
    return search(syncIndex(buildDocs(rows)), q)[0].terms
  }

  it('подсвечивает слова той же основы, в том числе по началу слова', () => {
    const segs = highlight('Ремонт кухни и ремонтом гаража', terms('ремонта'))
    expect(segs.filter((s) => s.hit).map((s) => s.text)).toEqual(['Ремонт', 'ремонтом'])
    expect(segs.map((s) => s.text).join('')).toBe('Ремонт кухни и ремонтом гаража')
    expect(highlight('Борщ на говядине', terms('говя')).filter((s) => s.hit).map((s) => s.text)).toEqual(['говядине'])
  })

  it('отрывок — вокруг совпадения, по границе слова', () => {
    const long = `${'слово '.repeat(30)}сметана ${'ещё '.repeat(40)}`
    const ex = excerpt(long, terms('сметану'), 60)!
    expect(ex.startsWith('…')).toBe(true)
    expect(ex.endsWith('…')).toBe(true)
    expect(ex).toContain('сметана')
    expect(ex.length).toBeLessThanOrEqual(62)
    expect(excerpt('ничего общего', terms('сметану'))).toBeNull()
  })

  it('Markdown в обычный текст', () => {
    expect(plainText('# План\n- [ ] купить плитку\n> цитата\n**жирный** [[Мастер|Иван]]')).toBe('План · купить плитку · цитата · жирный Иван')
  })

  it('теги по началу', () => {
    const docs = buildDocs(rows)
    expect(matchTags(docs, '#рем')).toEqual(['ремонт'])
    expect(matchTags(docs, 'по')).toEqual(['поездка'])
    expect(matchTags(docs, 'два слова')).toEqual([])
  })
})
