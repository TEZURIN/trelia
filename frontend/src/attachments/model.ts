// Вложения заметок и операций (SPEC.md 2.2): запись `attachment` (имя, тип, размер, ключ файла)
// синхронизируется как все объекты; сам файл шифруется своим ключом и загружается отдельно (transfer.ts).
// У заметки — note_id (в тексте вложение встраивается как в Obsidian: ![[имя файла]]), у операции
// (фото чека) — txn_id.
import { toB64 } from '../crypto/keys'
import { newFileKey } from '../crypto/file'
import { db } from '../db'
import { newId, removeObj, save } from '../store'
import { cleanName, uniqueName } from './names'
import { kickFiles } from './transfer'

export type Attachment = {
  id: string
  note_id?: string
  txn_id?: string
  name: string
  mime: string
  /** Размер расшифрованного файла, байты. */
  size: number
  /** Ключ файла (base64) — без него файл на сервере не открыть. */
  key: string
  w?: number
  h?: number
}

export const MAX_FILE = 25 * 1024 * 1024
/** Пауза перед удалением с сервера — пока можно нажать «Отменить». */
export const DELETE_GRACE_MS = 8000

/** Картинки, которые показываем в <img>. SVG — нет: открытый отдельно, он мог бы выполнить скрипт. */
export const isImage = (mime: string) => /^image\/(jpeg|png|gif|webp|avif|bmp)$/.test(mime)

export { cleanName, uniqueName }

export const embedOf = (name: string) => `![[${name}]]`

/** Имена из ![[…]] в тексте. */
export function extractEmbeds(text: string): string[] {
  return [...text.matchAll(/!\[\[([^\]\n|#]+)(?:\|[^\]\n]*)?\]\]/g)].map((m) => m[1].trim())
}

/** 1536 → «1,5 КБ». */
export function formatSize(bytes: number): string {
  const units = ['Б', 'КБ', 'МБ', 'ГБ']
  let v = bytes
  let u = 0
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  return `${(u === 0 || v >= 10 ? Math.round(v).toString() : v.toFixed(1)).replace('.', ',')} ${units[u]}`
}

export type Prepared = { data: Uint8Array; mime: string; name: string; w?: number; h?: number }

export type Owner = { note_id: string } | { txn_id: string }

const ownedBy = (data: Record<string, unknown>, owner: Owner) =>
  'note_id' in owner ? data.note_id === owner.note_id : data.txn_id === owner.txn_id

/** Вложения объекта (живые). */
export async function attachmentsOf(owner: Owner): Promise<Attachment[]> {
  return (await db.objects.where('type').equals('attachment').toArray())
    .filter((o) => !o.data.deleted && ownedBy(o.data, owner))
    .map((o) => ({ ...(o.data as Omit<Attachment, 'id'>), id: o.id }))
}

/** Сохранить вложение на устройстве и поставить в очередь загрузки. Возвращает запись вложения. */
export async function addAttachment(owner: Owner, file: Prepared): Promise<Attachment> {
  const taken = (await attachmentsOf(owner)).map((a) => a.name)
  const id = newId()
  const att: Attachment = {
    id,
    ...owner,
    name: uniqueName(cleanName(file.name), taken),
    mime: file.mime || 'application/octet-stream',
    size: file.data.length,
    key: toB64(newFileKey()),
    ...(file.w && file.h ? { w: file.w, h: file.h } : {}),
  }
  // Сначала файл, потом запись: другое устройство не должно увидеть вложение, которого нет даже здесь.
  await db.files.put({ id, data: file.data, state: 'upload' })
  const { id: _, ...fields } = att
  await save('attachment', id, fields)
  kickFiles()
  return att
}

/** Удалить вложение. С сервера файл уходит через DELETE_GRACE_MS — до этого «Отменить» его вернёт. */
export async function removeAttachment(id: string): Promise<void> {
  await removeObj(id)
  const row = await db.files.get(id)
  await db.files.put({ ...(row ?? { id }), state: 'delete', deleted_at: Date.now() })
  setTimeout(kickFiles, DELETE_GRACE_MS + 500)
}

export async function restoreAttachment(id: string): Promise<void> {
  await save('attachment', id, { deleted: false })
  const row = await db.files.get(id)
  // Файл есть здесь — загрузить ещё раз (если он уже на сервере, сервер ответит «есть» по размеру).
  if (row?.state === 'delete') await db.files.update(id, { state: row.data ? 'upload' : 'ok', deleted_at: undefined })
  kickFiles()
}
