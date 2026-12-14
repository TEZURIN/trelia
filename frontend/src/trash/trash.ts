// Корзина: удалённые задачи, заметки и операции хранятся TRASH_DAYS дней, их можно вернуть. Потом (или по
// «Удалить навсегда») содержимое стирается: все поля — null, остаётся только «удалено, стёрто», и это уходит
// на сервер обычной правкой — там тоже не остаётся текста. Время удаления — отметка часов поля deleted.
import type { Obj } from '../sync/merge'

export const TRASH_DAYS = 30
export const TRASH_TYPES = ['task', 'note', 'txn'] as const
export type TrashType = (typeof TRASH_TYPES)[number]
const DAY = 86_400_000
/** Подзадачи, удалённые в пределах этого времени после родителя, — «удалены вместе с ним». */
const TOGETHER_MS = 5_000

export type TrashItem = { obj: Obj; type: TrashType; at: number }

export function deletedAt(o: Obj): number | null {
  if (!o.data.deleted) return null
  const c = o.clock.deleted
  return c ? Number(c.split(':')[0]) : 0
}

const inTrash = (o: Obj) => (TRASH_TYPES as readonly string[]).includes(o.type) && !!o.data.deleted && !o.data.purged

/** Подзадача удалена вместе с удалённым родителем — показывается и возвращается с ним. */
function withParent(o: Obj, byId: Map<string, Obj>): boolean {
  const pid = o.data.parent_id as string | undefined
  const p = pid ? byId.get(pid) : undefined
  if (!p || !inTrash(p)) return false
  return (deletedAt(o) ?? 0) >= (deletedAt(p) ?? 0) - TOGETHER_MS
}

export function trashItems(rows: Obj[], now: number): TrashItem[] {
  const byId = new Map(rows.map((o) => [o.id, o]))
  return rows
    .filter((o) => inTrash(o) && !withParent(o, byId))
    .map((o) => ({ obj: o, type: o.type as TrashType, at: deletedAt(o) ?? 0 }))
    .filter((i) => now - i.at < TRASH_DAYS * DAY)
    .sort((a, b) => b.at - a.at)
}

export function daysLeft(at: number, now: number): number {
  return Math.max(1, Math.ceil((at + TRASH_DAYS * DAY - now) / DAY))
}

/** Что вернуть вместе с объектом: задача — с подзадачами, удалёнными заодно. */
export function restoreIds(rows: Obj[], o: Obj): string[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return [o.id, ...rows.filter((r) => r.data.parent_id === o.id && inTrash(r) && withParent(r, byId)).map((r) => r.id)]
}

/** Срок в корзине вышел — стереть. */
export function expired(rows: Obj[], now: number): Obj[] {
  return rows.filter((o) => inTrash(o) && now - (deletedAt(o) ?? 0) >= TRASH_DAYS * DAY)
}

export function purgePatch(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(data)) out[k] = null
  return { ...out, deleted: true, purged: true }
}
