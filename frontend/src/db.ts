// Локальная база на устройстве (IndexedDB через Dexie). Здесь — расшифрованные данные и мастер-ключ
// (SPEC.md 5.8: блокировка кодом закрывает экран, база не шифруется). Объекты модулей синхронизируются (sync/engine.ts).
import Dexie, { type Table } from 'dexie'

import type { Obj } from './sync/merge'

export type Session = {
  userId: string
  email: string
  totpEnabled: boolean
  /** Почта подтверждена кодом из письма. Нет поля — сессия старше подтверждения почты, считаем «да». */
  emailVerified?: boolean
  mk: Uint8Array
  /** Сервер отозвал сессию (сменили пароль на другом устройстве) — нужно войти заново, данные целы. */
  expired?: boolean
}

/** Код восстановления после регистрации — пока пользователь не подтвердил, что сохранил его. */
export type PendingRecovery = { code: string }

type MetaRow = { key: string; value: unknown }

/** Объект модулей (счёт, операция, задача…) с часами полей; seq — версия сервера, на которой он основан,
 *  rev — счётчик локальных правок (чтобы правка во время отправки не потерялась). */
export type ObjRow = Obj & { seq: number; rev: number; space?: string }
/** space — куда отправлять: нет — в личные записи, иначе id группы (SPEC.md 5.9). */
export type OutboxRow = { id: string; rev: number; space?: string }
/** Объект переехал из `from` (личное — '' или группа) в другое место: в старом месте вместо записи
 *  нужно оставить метку «перенесён» (seq — версия, на которой она основана). */
export type MoveRow = { key: string; id: string; type: string; from: string; to: string; seq: number }
/** Вложение на устройстве: расшифрованные байты (если есть) и что с ним надо сделать на сервере.
 *  upload — ещё не загружено; ok — на сервере; delete — удалить с сервера (после deleted_at + пауза на «Отменить»). */
export type FileRow = { id: string; data?: Uint8Array; state: 'upload' | 'ok' | 'delete'; error?: string; deleted_at?: number }

export class LocalDb extends Dexie {
  meta!: Table<MetaRow, string>
  objects!: Table<ObjRow, string>
  outbox!: Table<OutboxRow, string>
  files!: Table<FileRow, string>
  moves!: Table<MoveRow, string>
  constructor(name = 'app') {
    super(name)
    this.version(1).stores({ meta: 'key' })
    this.version(2).stores({ objects: 'id, type', outbox: 'id' })
    this.version(3).stores({ files: 'id, state' })
    // Группы: объект помнит, чей он (space), переезды между личным и группой — в moves.
    this.version(4).stores({ objects: 'id, type, space', moves: 'key' })
  }
}

export const db = new LocalDb()

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined
}

export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}

export async function delMeta(key: string) {
  await db.meta.delete(key)
}

/** Стереть всё с устройства (выход или вход другим пользователем). */
export async function wipeLocal() {
  await Promise.all(db.tables.map((t) => t.clear()))
  // Значок с числом задач и неразобранное из «Поделиться» — тоже данные этого аккаунта.
  await navigator.clearAppBadge?.().catch(() => undefined)
  if (typeof caches !== 'undefined') await caches.delete('share-inbox').catch(() => false)
}
