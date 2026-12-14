// Вложенные блокноты (SPEC.md 2.2): дерево, путь, поддерево, варианты «Внутри блокнота» без колец.
import { describe, expect, it } from 'vitest'

import { bookOptions, bookPath, childrenOf, subtree } from './notebooks'
import type { Notebook } from './model'

const nb = (id: string, parent_id: string | null, order: number): Notebook => ({ id, name: id.toUpperCase(), parent_id, order })
// work ─┬─ proj ── q1
//       └─ meet
// home
// lost (родитель удалён) — считается верхним уровнем
const BOOKS = [nb('home', null, 1), nb('work', null, 0), nb('meet', 'work', 1), nb('proj', 'work', 0), nb('q1', 'proj', 0), nb('lost', 'gone', 2)]

describe('вложенные блокноты', () => {
  it('дети по порядку; блокнот с удалённым родителем — на верхнем уровне', () => {
    expect(childrenOf(BOOKS, null).map((b) => b.id)).toEqual(['work', 'home', 'lost'])
    expect(childrenOf(BOOKS, 'work').map((b) => b.id)).toEqual(['proj', 'meet'])
  })

  it('путь от верхнего уровня; кольцо из-за одновременных правок не зацикливает', () => {
    expect(bookPath(BOOKS, 'q1').map((b) => b.id)).toEqual(['work', 'proj', 'q1'])
    expect(bookPath(BOOKS, 'nope')).toEqual([])
    const ring = [nb('a', 'b', 0), nb('b', 'a', 1)]
    expect(bookPath(ring, 'a').map((b) => b.id)).toEqual(['b', 'a'])
    // В кольце нет верхнего уровня — оба показываются наверху, а не пропадают.
    expect(childrenOf(ring, null).map((b) => b.id)).toEqual(['a', 'b'])
  })

  it('поддерево — сам блокнот и все вложенные', () => {
    expect([...subtree(BOOKS, 'work')].sort()).toEqual(['meet', 'proj', 'q1', 'work'])
    expect([...subtree(BOOKS, 'q1')]).toEqual(['q1'])
  })

  it('варианты «Внутри блокнота»: деревом с глубиной, без самого блокнота и его вложенных', () => {
    expect(bookOptions(BOOKS).map((o) => `${'·'.repeat(o.depth)}${o.id}`)).toEqual(['work', '·proj', '··q1', '·meet', 'home', 'lost'])
    expect(bookOptions(BOOKS, 'proj').map((o) => o.id)).toEqual(['work', 'meet', 'home', 'lost'])
  })
})
