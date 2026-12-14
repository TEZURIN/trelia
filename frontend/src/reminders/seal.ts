// Текст будильника шифруется на устройстве: AES-256-GCM (WebCrypto — его же умеет service worker),
// ключ = BLAKE2b(MK, «app.v1.notify»), AD = id будильника. Формат: iv(12) ‖ шифротекст.
// Расшифровка в service worker — public/push-sw.js (тот же формат).
export type AlarmText = { t: string; b: string; u: string; g: string }

const MAX_SEALED = 1024
const enc = new TextEncoder()

const importKey = (raw: Uint8Array, use: KeyUsage) => crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [use])

export async function sealAlarm(key: Uint8Array, id: string, text: AlarmText): Promise<Uint8Array> {
  const k = await importKey(key, 'encrypt')
  // Push-сервисы ограничивают размер — длинный текст укорачиваем (сначала тело, потом заголовок).
  const fit = { ...text, t: text.t.slice(0, 120), b: text.b.slice(0, 300) }
  for (;;) {
    const plain = enc.encode(JSON.stringify(fit))
    if (12 + plain.length + 16 <= MAX_SEALED || (!fit.b && fit.t.length < 10)) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, k, plain))
      const out = new Uint8Array(12 + ct.length)
      out.set(iv)
      out.set(ct, 12)
      return out
    }
    if (fit.b) fit.b = fit.b.slice(0, Math.floor(fit.b.length * 0.7))
    else fit.t = fit.t.slice(0, Math.floor(fit.t.length * 0.7))
  }
}

export async function openAlarm(key: Uint8Array, id: string, sealed: Uint8Array): Promise<AlarmText> {
  const k = await importKey(key, 'decrypt')
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.slice(0, 12), additionalData: enc.encode(id) }, k, sealed.slice(12) as BufferSource)
  return JSON.parse(new TextDecoder().decode(plain)) as AlarmText
}
