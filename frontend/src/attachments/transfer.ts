// Обмен файлами вложений с сервером. Очередь — таблица files: upload → зашифровать ключом из записи
// вложения и загрузить; delete → удалить с сервера (после паузы на «Отменить»).
// Скачивание — по требованию (экран показывает вложение): расшифровали — сохранили на устройстве,
// дальше оно открывается без сети.
import { ApiError, api, apiBytes } from '../api'
import { decryptFile, encryptFile } from '../crypto/file'
import { fromB64 } from '../crypto/keys'
import { db } from '../db'
import { toast } from '../toast'

const GRACE_MS = 8000
let running = false
let again = false
let quotaWarned = false

/** Обработать очередь (повторный вызов во время работы — ещё один проход после текущего). */
export function kickFiles(): void {
  if (running) {
    again = true
    return
  }
  running = true
  void (async () => {
    try {
      do {
        again = false
        await pass()
      } while (again)
    } catch (e) {
      if (!(e instanceof ApiError && e.offline)) console.warn('вложения: очередь', e)
    } finally {
      running = false
    }
  })()
}

async function liveRecord(id: string) {
  const rec = await db.objects.get(id)
  return rec && !rec.data.deleted ? rec : null
}

async function pass(): Promise<void> {
  // Вложение удалили на другом устройстве — убрать копию отсюда. С сервера его удаляет то устройство:
  // там могли нажать «Отменить», а до нас это дошло бы позже.
  for (const row of await db.files.where('state').equals('ok').toArray()) {
    const rec = await db.objects.get(row.id)
    if (rec?.data.deleted) await db.files.delete(row.id)
  }

  for (const row of await db.files.where('state').equals('upload').toArray()) {
    const rec = await liveRecord(row.id)
    if (!rec || !row.data) continue
    try {
      const ct = encryptFile(fromB64(String(rec.data.key)), row.id, row.data)
      await apiBytes('PUT', `/blobs/${row.id}`, ct)
      await db.files.update(row.id, { state: 'ok', error: undefined })
    } catch (e) {
      if (e instanceof ApiError && e.offline) throw e
      const message = e instanceof Error ? e.message : 'Не удалось загрузить'
      await db.files.update(row.id, { error: message })
      if (e instanceof ApiError && e.code === 'quota' && !quotaWarned) {
        quotaWarned = true
        toast(message)
      }
    }
  }

  let later = false
  for (const row of await db.files.where('state').equals('delete').toArray()) {
    if (await liveRecord(row.id)) {
      // Вернули кнопкой «Отменить».
      await db.files.update(row.id, { state: row.data ? 'upload' : 'ok', deleted_at: undefined })
      continue
    }
    if (Date.now() - (row.deleted_at ?? 0) < GRACE_MS) {
      later = true
      continue
    }
    await api('DELETE', `/blobs/${row.id}`)
    await db.files.delete(row.id)
  }
  if (later) setTimeout(kickFiles, GRACE_MS)
}

export class NotUploadedYet extends Error {}

const loading = new Map<string, Promise<Uint8Array>>()

/** Байты вложения: с устройства или с сервера (расшифровать и сохранить). */
export function loadFile(att: { id: string; key: string }): Promise<Uint8Array> {
  let p = loading.get(att.id)
  if (!p) {
    p = (async () => {
      const row = await db.files.get(att.id)
      if (row?.data) return row.data
      let ct: Uint8Array
      try {
        ct = await apiBytes('GET', `/blobs/${att.id}`)
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) throw new NotUploadedYet()
        throw e
      }
      const data = decryptFile(fromB64(att.key), att.id, ct)
      // Пока качали, вложение могли удалить — тогда не сохраняем.
      if (await liveRecord(att.id)) await db.files.put({ id: att.id, data, state: 'ok' })
      return data
    })().finally(() => loading.delete(att.id))
    loading.set(att.id, p)
  }
  return p
}

export type Usage = { used: number; quota: number; max_file: number }
export const fetchUsage = () => api<Usage>('GET', '/blobs/usage')
