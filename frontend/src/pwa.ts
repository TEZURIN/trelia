// Обновление приложения.
//
// Service worker держит копию сайта для работы без сети, поэтому новая версия сначала
// скачивается в фоне, а когда она готова, страница перезагружается (onNeedReload).
//
// На iPhone этого мало: открытое приложение месяцами живёт в памяти, и бывает, что service
// worker уже обновился, а сама страница — нет (событие прошло мимо). Поэтому есть вторая,
// независимая проверка: /version.json (его service worker не кэширует) сравнивается со
// своей сборкой. Не совпало — штатное обновление, затем перезагрузка, затем полный сброс
// копии сайта (кэши и service worker; данные на телефоне — IndexedDB — не трогаются).
// Все правки сразу пишутся в IndexedDB, так что перезагрузка ничего не теряет.
import { registerSW } from 'virtual:pwa-register'

export const buildTime: string = __BUILD_TIME__

let registration: ServiceWorkerRegistration | undefined

registerSW({
  immediate: true,
  onNeedReload() {
    location.reload()
  },
  onRegisteredSW(_url, r) {
    registration = r
  },
})

/** Сборка на сервере; null — нет сети или ответа. */
async function serverBuild(): Promise<string | null> {
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!r.ok) return null
    const v = (await r.json()) as { build?: unknown }
    return typeof v.build === 'string' ? v.build : null
  } catch {
    return null
  }
}

const ATTEMPTS_KEY = 'app:update-attempts'

/** Попытки обновиться до этой сборки в этой вкладке: не больше двух, чтобы не зациклиться. */
function nextAttempt(build: string): number {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ATTEMPTS_KEY) ?? 'null') as { build: string; n: number } | null
    const n = saved?.build === build ? saved.n + 1 : 1
    sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify({ build, n }))
    return n
  } catch {
    return 1
  }
}

async function resetSiteCopy() {
  const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? []
  await Promise.all(regs.map((r) => r.unregister()))
  if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k)))
}

let checking = false

/** Проверить, не вышла ли новая версия, и перейти на неё. true — обновление началось. */
export async function checkForUpdate(): Promise<boolean> {
  if (checking || !navigator.onLine) return false
  checking = true
  try {
    const latest = await serverBuild()
    if (!latest || latest === buildTime) return false
    // Сначала штатно: service worker скачает новую версию и сам перезагрузит страницу.
    await registration?.update().catch(() => undefined)
    await new Promise((r) => setTimeout(r, 8000))
    const attempt = nextAttempt(latest)
    if (attempt === 1) location.reload()
    else if (attempt === 2) {
      await resetSiteCopy()
      location.reload()
    }
    return attempt <= 2
  } finally {
    checking = false
  }
}

// При запуске, при возвращении в приложение и раз в полчаса.
setTimeout(() => void checkForUpdate(), 3000)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void checkForUpdate()
})
setInterval(() => void checkForUpdate(), 30 * 60 * 1000)
