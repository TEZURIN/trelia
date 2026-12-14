// Вход по лицу или отпечатку: ключ доступа (WebAuthn) на этом устройстве, с проверкой пользователя.
// Сервер не участвует: браузер отдаёт подпись только после Face ID / отпечатка / кода телефона, а мы
// проверяем флаг «пользователь проверен» в ответе. Это замок на экран, а не вход в аккаунт.
import { brand } from '../brand'

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const toB64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)))
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function bioAvailable(): Promise<boolean> {
  try {
    return typeof PublicKeyCredential !== 'undefined' && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
  } catch {
    return false
  }
}

/** Создать ключ доступа на устройстве. Отмена — исключение NotAllowedError. */
export async function bioEnroll(email: string): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: rand(32),
      rp: { name: brand.name },
      user: { id: rand(16), name: email, displayName: `${email} — блокировка` },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null
  if (!cred) throw new DOMException('cancel', 'NotAllowedError')
  return toB64(cred.rawId)
}

/** Проверить лицо или отпечаток. false — отменили или проверка не прошла. */
export async function bioCheck(credId: string): Promise<boolean> {
  try {
    const a = (await navigator.credentials.get({
      publicKey: {
        challenge: rand(32),
        allowCredentials: [{ type: 'public-key', id: fromB64(credId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null
    if (!a) return false
    const data = new Uint8Array((a.response as AuthenticatorAssertionResponse).authenticatorData)
    // Байт флагов — после 32 байт хеша RP ID; бит 2 — UV, пользователь проверен.
    return (data[32] & 0x04) !== 0
  } catch {
    return false
  }
}
