// Отправка будильников на сервер. Набор пересчитывается при изменении задач и настроек и уходит
// целиком (сервер заменяет будущие будильники); одинаковый набор повторно не отправляется.
import { api } from '../api'
import { notifyKey, ready, toB64 } from '../crypto/keys'
import { db, getMeta, setMeta } from '../db'
import { SETTINGS_ID } from '../money/palette'
import type { Task } from '../tasks/lists'
import { type Alarm, computeAlarms } from './alarms'
import { sealAlarm } from './seal'

export const DEFAULT_DIGEST = '09:00'
export type ReminderSettings = { reminders?: boolean; digest_time?: string | null; main_currency?: string }

const KEY_META = 'notify_key'
const HASH_META = 'alarms_hash'

/** Ключ текстов напоминаний — в локальную базу: оттуда его берёт service worker (public/push-sw.js). */
export async function ensureNotifyKey(mk: Uint8Array): Promise<void> {
  await ready()
  await setMeta(KEY_META, notifyKey(mk))
}

/** Пробное напоминание живёт в наборе 2 минуты — пока сервер его не отправит. */
let extra: Alarm[] = []
export function addTestAlarm(a: Alarm) {
  extra = [...extra.filter((x) => x.fireAt > Date.now() - 120_000), a]
}

let running: Promise<SyncResult> | null = null
export type SyncResult = { pending: number; devices: number } | null

/** Пересчитать и отправить. null — не нужно было или нет связи (попробуем при следующем изменении). */
export function syncAlarms(force = false): Promise<SyncResult> {
  const run = async (): Promise<SyncResult> => {
    await ready()
    const settings = ((await db.objects.get(SETTINGS_ID))?.data ?? {}) as ReminderSettings
    const tasks = (await db.objects.where('type').equals('task').toArray()).filter((o) => !o.data.deleted).map((o) => ({ ...o.data, id: o.id }) as unknown as Task)
    const now = Date.now()
    extra = extra.filter((x) => x.fireAt > now - 120_000)
    const alarms = settings.reminders
      ? [...computeAlarms(tasks, { now, digestTime: settings.digest_time === undefined ? DEFAULT_DIGEST : settings.digest_time, mainCurrency: settings.main_currency ?? 'RUB' }), ...extra]
      : []
    const hash = JSON.stringify(alarms.map((a) => [a.id, a.fireAt, a.title, a.body]))
    if (!force && hash === (await getMeta<string>(HASH_META))) return null
    const key = await getMeta<Uint8Array>(KEY_META)
    if (!key) return null
    const body = await Promise.all(
      alarms.map(async (a) => ({ id: a.id, fire_at: a.fireAt, payload: toB64(await sealAlarm(key, a.id, { t: a.title, b: a.body, u: a.url, g: a.tag })) })),
    )
    try {
      const res = await api<{ pending: number; devices: number }>('PUT', '/push/alarms', { alarms: body })
      await setMeta(HASH_META, hash)
      return res
    } catch {
      return null
    }
  }
  // Один запрос за раз; следующий — после текущего.
  const next = (running ?? Promise.resolve(null)).then(run, run)
  running = next
  return next
}
