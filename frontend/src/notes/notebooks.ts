// Вложенные блокноты (SPEC.md 2.2), как папки в Obsidian. Родитель — parent_id. Блокнот, чей родитель удалён
// (или попал в кольцо из-за одновременных правок с двух устройств), показывается на верхнем уровне.
import type { Notebook } from './model'

const byOrder = (a: Notebook, b: Notebook) => a.order - b.order || a.name.localeCompare(b.name, 'ru')

/** Есть ли у блокнота настоящий родитель (существует и не образует кольцо). */
function rootOf(books: Notebook[]): (b: Notebook) => boolean {
  const byId = new Map(books.map((b) => [b.id, b]))
  return (b) => {
    const seen = new Set([b.id])
    let p = b.parent_id ? byId.get(b.parent_id) : undefined
    while (p) {
      if (seen.has(p.id)) return true // кольцо — считаем верхним уровнем
      seen.add(p.id)
      p = p.parent_id ? byId.get(p.parent_id) : undefined
    }
    return !b.parent_id || !byId.has(b.parent_id)
  }
}

export function childrenOf(books: Notebook[], parent: string | null): Notebook[] {
  if (parent === null) {
    const isRoot = rootOf(books)
    return books.filter(isRoot).sort(byOrder)
  }
  return books.filter((b) => b.parent_id === parent && b.id !== parent).sort(byOrder)
}

/** Путь от верхнего уровня до блокнота (включительно). Неизвестный — []. */
export function bookPath(books: Notebook[], id: string): Notebook[] {
  const byId = new Map(books.map((b) => [b.id, b]))
  const out: Notebook[] = []
  const seen = new Set<string>()
  let cur = byId.get(id)
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    out.unshift(cur)
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
  }
  return out
}

/** Блокнот и все вложенные в него. */
export function subtree(books: Notebook[], id: string): Set<string> {
  const out = new Set([id])
  for (let added = true; added; ) {
    added = false
    for (const b of books) {
      if (b.parent_id && out.has(b.parent_id) && !out.has(b.id)) {
        out.add(b.id)
        added = true
      }
    }
  }
  return out
}

/** Все блокноты деревом (глубина для отступа); except — без него и вложенных (нельзя положить блокнот в самого себя). */
export function bookOptions(books: Notebook[], except?: string): { id: string; name: string; depth: number }[] {
  const skip = except ? subtree(books, except) : new Set<string>()
  const out: { id: string; name: string; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (list: Notebook[], depth: number) => {
    for (const b of list) {
      if (skip.has(b.id) || seen.has(b.id)) continue
      seen.add(b.id)
      out.push({ id: b.id, name: b.name, depth })
      walk(childrenOf(books, b.id), depth + 1)
    }
  }
  walk(childrenOf(books, null), 0)
  return out
}
