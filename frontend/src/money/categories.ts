// Свои категории (SPEC.md 2.3): порядок, скрытие, удаление только неиспользованных.
import type { Category, CategoryKind, Txn } from './stats'

/** Поменять местами с соседом того же вида. Возвращает изменения порядка (пусто — двигать некуда). */
export function moveCategory(list: Category[], id: string, dir: -1 | 1): { id: string; order: number }[] {
  const me = list.find((c) => c.id === id)
  if (!me) return []
  const same = list.filter((c) => c.kind === me.kind).sort((a, b) => a.order - b.order)
  const i = same.findIndex((c) => c.id === id)
  const other = same[i + dir]
  if (!other) return []
  return [
    { id: me.id, order: other.order },
    { id: other.id, order: me.order },
  ]
}

/** Категорию, по которой уже есть операции или платежи, удалить нельзя — только скрыть (история не ломается). */
export function canDelete(id: string, txns: Pick<Txn, 'category_id'>[], tasks: { category_id?: string }[]): boolean {
  return !txns.some((t) => t.category_id === id) && !tasks.some((t) => t.category_id === id)
}

/** Категории для выбора: вида kind, без скрытых (кроме уже выбранной), по порядку. */
export function visibleCategories(list: Category[], kind: CategoryKind, selected?: string): Category[] {
  return list.filter((c) => c.kind === kind && (!c.archived || c.id === selected)).sort((a, b) => a.order - b.order)
}
