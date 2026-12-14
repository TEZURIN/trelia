// Заблокировано ли приложение сейчас. При запуске — да (если блокировка включена); после ухода из
// приложения — по выбранному времени. «Сразу» блокирует уже при уходе, чтобы и снимок в переключателе
// приложений был закрыт.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'

import { api } from '../api'
import { type Session, getMeta, setMeta } from '../db'
import { type LockSettings, disableLock, getLock, lockDue } from './lock'

let locked: boolean | null = null
const subs = new Set<() => void>()
const set = (v: boolean) => {
  if (locked === v) return
  locked = v
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

let unlockedAt = 0
export const lockNow = () => set(true)
/** afterBio — открыли лицом/отпечатком: системное окно проверки ещё закрывается, его уход в фон не считаем. */
export const unlock = (afterBio = false) => {
  unlockedAt = afterBio ? Date.now() : 0
  set(false)
}

/** Окно Face ID / пасскея на iPhone уводит страницу в фон — это не уход из приложения. */
const SETTLE_MS = 2000

/**
 * Считать ли уход в фон уходом из приложения. Нет — если экран уже заблокирован (это системное окно
 * проверки лица поверх замка) или только что разблокирован (окно ещё закрывается): иначе при «Сразу»
 * замок появлялся снова и просил лицо ещё раз.
 */
export function countsAsLeave(isLocked: boolean, now: number, lastUnlock: number): boolean {
  return !isLocked && now - lastUnlock >= SETTLE_MS
}

/** null — ещё не знаем (не показываем ничего, чтобы данные не мелькнули до замка). */
export function useAppLock(): { lock?: LockSettings; locked: boolean } | null {
  const data = useLiveQuery(async () => ({ lock: await getLock() }))
  const cur = useSyncExternalStore(subscribe, () => locked)
  const lock = data?.lock
  const has = !!lock
  const after = lock?.after ?? 0

  useEffect(() => {
    if (!data) return
    if (!has) set(false)
    else if (locked === null) set(true)
  }, [data, has])

  useEffect(() => {
    if (!has) return
    let hiddenAt: number | null = null
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        if (!countsAsLeave(!!locked, Date.now(), unlockedAt)) {
          hiddenAt = null
          return
        }
        hiddenAt = Date.now()
        if (after === 0) set(true)
      } else if (lockDue(hiddenAt, Date.now(), after)) set(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [has, after])

  if (!data || cur === null) return null
  return { lock, locked: has && cur }
}

/**
 * Забыли код: выйти из сессии на этом устройстве (данные остаются) и войти паролем аккаунта.
 * Флаг relogin не даёт проверке сессии снять «нужно войти», если сервер не успел её отозвать (нет сети).
 */
export async function forgotPin(): Promise<void> {
  await api('POST', '/auth/logout', {}).catch(() => undefined)
  await setMeta('relogin', true)
  await disableLock()
  const s = await getMeta<Session>('session')
  if (s) await setMeta('session', { ...s, expired: true })
  set(false)
}
