// Подписка этого браузера на Web Push (SPEC.md 5.5).
import { api } from '../api'
import { SETTINGS_ID } from '../money/palette'
import { save } from '../store'
import { syncAlarms } from './sync'

export type PushState = 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator)) return undefined
  return (await navigator.serviceWorker.getRegistration()) ?? undefined
}

export async function pushState(): Promise<PushState> {
  if (!supported()) {
    // На iPhone push есть только у приложения, добавленного на экран «Домой» (свойство standalone есть только в Safari на iOS).
    return (navigator as Navigator & { standalone?: boolean }).standalone === false ? 'ios-install' : 'unsupported'
  }
  if (Notification.permission === 'denied') return 'denied'
  const reg = await registration()
  if (!reg) return 'unsupported'
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off'
}

const fromB64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const toB64 = (b: ArrayBuffer | null) => (b ? btoa(String.fromCharCode(...new Uint8Array(b))) : '')

/** Включить на этом устройстве: разрешение, подписка, отправка подписки и будильников. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return pushState()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const reg = await navigator.serviceWorker.ready
  const { public_key } = await api<{ public_key: string }>('GET', '/push/key')
  let sub = await reg.pushManager.getSubscription()
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64Url(public_key) as BufferSource })
  await api('PUT', '/push/subscription', { endpoint: sub.endpoint, p256dh: toB64(sub.getKey('p256dh')), auth: toB64(sub.getKey('auth')) })
  await save('settings', SETTINGS_ID, { reminders: true })
  await syncAlarms(true)
  return 'on'
}

/** Выключить на этом устройстве. Если больше нигде не включено — будильники на сервере стираются. */
export async function disablePush(): Promise<PushState> {
  const sub = await (await registration())?.pushManager.getSubscription()
  if (sub) {
    await api('DELETE', '/push/subscription', { endpoint: sub.endpoint }).catch(() => undefined)
    await sub.unsubscribe().catch(() => undefined)
  }
  const res = await syncAlarms(true)
  if (res && res.devices === 0) {
    await save('settings', SETTINGS_ID, { reminders: false })
    await syncAlarms(true)
  }
  return pushState()
}

/** При выходе: отписать браузер (сервер и так удалит подписку вместе с сессией). */
export async function dropBrowserSubscription(): Promise<void> {
  const sub = await (await registration())?.pushManager.getSubscription().catch(() => null)
  await sub?.unsubscribe().catch(() => undefined)
}
