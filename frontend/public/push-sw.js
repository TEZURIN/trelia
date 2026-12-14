// Напоминания в service worker (SPEC.md 5.5). Подключается к service worker, который собирает
// vite-plugin-pwa (workbox.importScripts). Сервер присылает {id, p}: p — будильник, зашифрованный
// на устройстве (AES-256-GCM, iv(12) ‖ шифротекст, AD = id); ключ лежит в локальной базе (meta.notify_key).
/* eslint-disable no-restricted-globals */

function readNotifyKey() {
  return new Promise((resolve) => {
    const req = indexedDB.open('app')
    // Базы ещё нет (вышли из аккаунта) — не создавать пустую.
    req.onupgradeneeded = () => req.transaction.abort()
    req.onerror = () => resolve(null)
    req.onsuccess = () => {
      const idb = req.result
      try {
        const get = idb.transaction('meta', 'readonly').objectStore('meta').get('notify_key')
        get.onsuccess = () => {
          resolve(get.result ? get.result.value : null)
          idb.close()
        }
        get.onerror = () => {
          resolve(null)
          idb.close()
        }
      } catch {
        resolve(null)
        idb.close()
      }
    }
  })
}

async function openAlarm(id, payloadB64) {
  const raw = await readNotifyKey()
  if (!raw) return null
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt'])
  const sealed = Uint8Array.from(atob(payloadB64), (c) => c.charCodeAt(0))
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.subarray(0, 12), additionalData: new TextEncoder().encode(id) },
    key,
    sealed.subarray(12),
  )
  return JSON.parse(new TextDecoder().decode(plain))
}

const safeUrl = (u) => (typeof u === 'string' && u.startsWith('/') && !u.startsWith('//') ? u : '/')

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let text = null
      try {
        const msg = event.data ? event.data.json() : null
        if (msg && msg.id && msg.p) text = await openAlarm(msg.id, msg.p)
      } catch {
        text = null
      }
      // Браузер требует показать уведомление на каждое сообщение; не расшифровалось — нейтральный текст.
      if (!text) text = { t: 'Напоминание', b: 'Откройте приложение, чтобы посмотреть.', u: '/', g: 'reminder' }
      await self.registration.showNotification(text.t, {
        body: text.b,
        tag: text.g || undefined,
        data: { url: safeUrl(text.u) },
        icon: '/icons/icon-192.png',
        lang: 'ru',
      })
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(safeUrl(event.notification.data && event.notification.data.url), self.location.origin).href
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const c of all) {
        if ('focus' in c) {
          await c.focus()
          if ('navigate' in c) await c.navigate(url).catch(() => undefined)
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})

// Браузер сменил подписку — сообщить серверу новую (сессия — в cookie, она доступна и здесь).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription && event.oldSubscription.options.applicationServerKey
      if (!key) return
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
      const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
      await fetch('/api/v1/push/subscription', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint, p256dh: b64(sub.getKey('p256dh')), auth: b64(sub.getKey('auth')) }),
      })
    })(),
  )
})
