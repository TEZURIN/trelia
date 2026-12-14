// Действия корзины: вернуть (с подзадачами, удалёнными заодно), стереть навсегда (заметку — вместе с вложениями,
// операцию — вместе с фото чека), очистить, стереть то, у чего вышел срок (при запуске синхронизации).
import { attachmentsOf, removeAttachment } from '../attachments/model'
import { db } from '../db'
import { purgeVersions } from '../notes/versions'
import { save } from '../store'
import type { Obj } from '../sync/merge'
import { TRASH_TYPES, expired, purgePatch, restoreIds, trashItems } from './trash'

async function rows(): Promise<Obj[]> {
  return db.objects.where('type').anyOf([...TRASH_TYPES]).toArray()
}

export async function restoreFromTrash(id: string): Promise<void> {
  const all = await rows()
  const o = all.find((r) => r.id === id)
  if (!o) return
  for (const rid of restoreIds(all, o)) await save(all.find((r) => r.id === rid)!.type, rid, { deleted: false })
}

async function purge(list: Obj[]): Promise<void> {
  for (const o of list) {
    await save(o.type, o.id, purgePatch(o.data))
    if (o.type === 'note') await purgeVersions(o.id)
    if (o.type === 'note' || o.type === 'txn') {
      for (const a of await attachmentsOf(o.type === 'note' ? { note_id: o.id } : { txn_id: o.id })) await removeAttachment(a.id)
    }
  }
}

/** Стереть навсегда — объект и то, что удалено вместе с ним. */
export async function purgeForever(id: string): Promise<void> {
  const all = await rows()
  const o = all.find((r) => r.id === id)
  if (o) await purge(restoreIds(all, o).map((rid) => all.find((r) => r.id === rid)!))
}

export async function emptyTrash(): Promise<number> {
  const all = await rows()
  const items = trashItems(all, Date.now())
  await purge(items.flatMap((i) => restoreIds(all, i.obj).map((rid) => all.find((r) => r.id === rid)!)))
  return items.length
}

export async function purgeExpired(): Promise<number> {
  const list = expired(await rows(), Date.now())
  await purge(list)
  return list.length
}
