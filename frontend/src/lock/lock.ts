// Блокировка приложения на этом устройстве (SPEC.md 5.8): код из 4 цифр и вход по лицу или отпечатку.
// Настройки — в meta локальной базы, не синхронизируются: у каждого устройства свой код. Код хранится
// только хешем Argon2id. Ошибки копятся в базе (перезапуск не обнуляет), с пятой — растущие паузы.
// Это защита от того, кто взял разблокированный телефон; данные в IndexedDB при этом не шифруются.
import { delMeta, getMeta, setMeta } from '../db'
import { derivePasswordKeysAsync } from '../crypto/kdf'
import { fromB64, newKdf, ready, toB64 } from '../crypto/keys'

export const PIN_LENGTH = 4
/** Через сколько секунд после ухода из приложения блокировать. */
export const LOCK_AFTER = [0, 60, 300, 900] as const
export const DEFAULT_AFTER = 60

// Код короткий — перебор упирается в паузы, а не в стоимость хеша; хватит лёгких параметров.
const PIN_COST = { ops: 2, mem: 19 * 1024 * 1024 }

export type LockSettings = {
  pin: { salt: string; ops: number; mem: number; hash: string }
  /** Ключ доступа для входа по лицу или отпечатку (WebAuthn, только на этом устройстве). */
  bio?: { credId: string }
  after: number
  failures: number
  /** До какого момента (мс) нельзя пробовать снова. */
  until?: number
}

const KEY = 'lock'

export const getLock = () => getMeta<LockSettings>(KEY)

async function pinHash(pin: string, kdf: { salt: Uint8Array; ops: number; mem: number }): Promise<string> {
  await ready()
  return toB64((await derivePasswordKeysAsync(`pin:${pin}`, kdf)).authKey)
}

/** Включить блокировку или сменить код (остальные настройки сохраняются). */
export async function enableLock(pin: string): Promise<void> {
  await ready()
  const kdf = newKdf(PIN_COST)
  const prev = await getLock()
  await setMeta(KEY, {
    after: prev?.after ?? DEFAULT_AFTER,
    bio: prev?.bio,
    pin: { salt: toB64(kdf.salt), ops: kdf.ops, mem: kdf.mem, hash: await pinHash(pin, kdf) },
    failures: 0,
  } satisfies LockSettings)
}

export const disableLock = () => delMeta(KEY)

export async function updateLock(fields: Partial<Pick<LockSettings, 'after' | 'bio'>>): Promise<void> {
  const cur = await getLock()
  if (cur) await setMeta(KEY, { ...cur, ...fields })
}

/** Пауза после n-й ошибки подряд: первые четыре — без паузы. */
export function waitFor(failures: number): number {
  if (failures < 5) return 0
  return [30_000, 60_000, 120_000, 300_000][failures - 5] ?? 900_000
}

export type PinResult = { ok: true } | { ok: false; failures: number; wait?: number }

export async function verifyPin(pin: string, now = Date.now()): Promise<PinResult> {
  const cur = await getLock()
  if (!cur) return { ok: true }
  if (cur.until && now < cur.until) return { ok: false, failures: cur.failures, wait: cur.until - now }
  const hash = await pinHash(pin, { salt: fromB64(cur.pin.salt), ops: cur.pin.ops, mem: cur.pin.mem })
  if (hash === cur.pin.hash) {
    await setMeta(KEY, { ...cur, failures: 0, until: undefined })
    return { ok: true }
  }
  const failures = cur.failures + 1
  const wait = waitFor(failures)
  await setMeta(KEY, { ...cur, failures, until: wait ? now + wait : undefined })
  return wait ? { ok: false, failures, wait } : { ok: false, failures }
}

/** Вход по лицу или отпечатку тоже сбрасывает счёт ошибок. */
export async function resetFailures(): Promise<void> {
  const cur = await getLock()
  if (cur && (cur.failures || cur.until)) await setMeta(KEY, { ...cur, failures: 0, until: undefined })
}

/** Пора ли блокировать: из приложения ушли в hiddenAt, блокировка через after секунд. */
export function lockDue(hiddenAt: number | null, now: number, after: number): boolean {
  return hiddenAt !== null && now - hiddenAt >= after * 1000
}
