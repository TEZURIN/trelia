// Ключи и шифрование на устройстве (SPEC.md 5.2). Сервер не видит ни пароля, ни ключей.
//
//   пароль ──Argon2id(соль)──► 64 байта = KEK (32) ‖ authKey (32)
//   MK (случайный) ──XChaCha20-Poly1305(KEK)──► wrappedMk          → сервер
//   ключ восстановления (случайный) ──BLAKE2b──► wrapKey, authKey   → recoveryWrappedMk
//   запись ──XChaCha20-Poly1305(BLAKE2b(MK, «app.v1.record»), AD = версия ‖ id)──► шифротекст
//
// Метки нейтральные, без названия продукта: переименование не должно ломать расшифровку.
// Менять их нельзя — иначе не откроются уже сохранённые данные.
import sodium from 'libsodium-wrappers-sumo'

export const LABEL = {
  kek: 'app.v1.kek',
  recovery: 'app.v1.recovery',
  recoveryWrap: 'app.v1.recovery.wrap',
  recoveryAuth: 'app.v1.recovery.auth',
  recoveryCheck: 'app.v1.recovery.check',
  record: 'app.v1.record',
  file: 'app.v1.file',
  notify: 'app.v1.notify',
  inviteKey: 'app.v1.invite.key',
  inviteProof: 'app.v1.invite.proof',
  invite: 'app.v1.invite',
} as const

/** Параметры Argon2id по умолчанию — совпадают с сервером (DEFAULT_KDF_*). */
export const DEFAULT_KDF = { ops: 3, mem: 64 * 1024 * 1024 }
const RECORD_FORMAT = 1
const NONCE = 24

export type KdfCost = { ops: number; mem: number }
export type Kdf = KdfCost & { salt: Uint8Array }
export type WrapKind = 'password' | 'recovery'

/** Ключ не подошёл или данные повреждены — сказать это точнее нельзя (так устроен AEAD). */
export class WrongKeyError extends Error {
  constructor() {
    super('Ключ не подходит или данные повреждены')
    this.name = 'WrongKeyError'
  }
}

let readyPromise: Promise<void> | null = null
/** libsodium грузит WebAssembly — дождаться один раз перед любыми операциями. */
export function ready(): Promise<void> {
  readyPromise ??= sodium.ready
  return readyPromise
}

const utf8 = new TextEncoder()
const fromUtf8 = new TextDecoder()

function subkey(key: Uint8Array, label: string): Uint8Array {
  return sodium.crypto_generichash(32, utf8.encode(label), key)
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function seal(key: Uint8Array, msg: Uint8Array, ad: Uint8Array): Uint8Array {
  const nonce = sodium.randombytes_buf(NONCE)
  return concat(nonce, sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(msg, ad, null, nonce, key))
}

function open(key: Uint8Array, sealed: Uint8Array, ad: Uint8Array): Uint8Array {
  if (sealed.length < NONCE + 16) throw new WrongKeyError()
  try {
    return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, sealed.subarray(NONCE), ad, sealed.subarray(0, NONCE), key)
  } catch {
    throw new WrongKeyError()
  }
}

// ---------- пароль ----------

export function newKdf(cost: KdfCost = DEFAULT_KDF): Kdf {
  return { salt: sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES), ...cost }
}

/** Argon2id → ключ-обёртка мастер-ключа и ключ входа. Медленно намеренно (≈0,5–1 с на телефоне). */
export function derivePasswordKeys(password: string, kdf: Kdf): PasswordKeys {
  const out = sodium.crypto_pwhash(64, utf8.encode(password.normalize('NFC')), kdf.salt, kdf.ops, kdf.mem, sodium.crypto_pwhash_ALG_ARGON2ID13)
  return { kek: out.slice(0, 32), authKey: out.slice(32) }
}

const wrapLabel = (kind: WrapKind) => utf8.encode(kind === 'password' ? LABEL.kek : LABEL.recovery)

export function wrapMasterKey(mk: Uint8Array, key: Uint8Array, kind: WrapKind): Uint8Array {
  return seal(key, mk, wrapLabel(kind))
}

export function unwrapMasterKey(wrapped: Uint8Array, key: Uint8Array, kind: WrapKind): Uint8Array {
  return open(key, wrapped, wrapLabel(kind))
}

// ---------- ключ восстановления ----------

/** Crockford base32: без I, L, O, U — их не спутать с 1 и 0. */
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CHECK_BYTES = 3

function checksum(rk: Uint8Array): Uint8Array {
  return sodium.crypto_generichash(16, rk, utf8.encode(LABEL.recoveryCheck)).subarray(0, CHECK_BYTES)
}

/** 32 байта + 3 байта контрольной суммы = 56 знаков, группами по 4: «7K2M-…». */
export function formatRecoveryKey(rk: Uint8Array): string {
  const bytes = concat(rk, checksum(rk))
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out.match(/.{1,4}/g)!.join('-')
}

/** Разобрать набранный код. null — код неполный или с опечаткой. */
export function parseRecoveryKey(text: string): Uint8Array | null {
  const clean = text
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (clean.length !== 56) return null
  const bytes: number[] = []
  let bits = 0
  let value = 0
  for (const ch of clean) {
    const v = B32.indexOf(ch)
    if (v < 0) return null
    value = (value << 5) | v
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
    value &= (1 << bits) - 1
  }
  const all = Uint8Array.from(bytes)
  const rk = all.slice(0, 32)
  const check = all.subarray(32, 32 + CHECK_BYTES)
  return sodium.memcmp(checksum(rk), check) ? rk : null
}

export function recoveryKeys(rk: Uint8Array): { wrapKey: Uint8Array; authKey: Uint8Array } {
  return { wrapKey: subkey(rk, LABEL.recoveryWrap), authKey: subkey(rk, LABEL.recoveryAuth) }
}

// ---------- аккаунт ----------

export type AccountKeys = {
  mk: Uint8Array
  kdf: Kdf
  authKey: Uint8Array
  wrappedMk: Uint8Array
  recoveryAuthKey: Uint8Array
  recoveryWrappedMk: Uint8Array
  /** Показать пользователю один раз. */
  recoveryCode: string
}

export type PasswordKeys = { kek: Uint8Array; authKey: Uint8Array }

/** Регистрация из уже выведенных ключей пароля (Argon2id считается в воркере, см. kdf.ts). */
export function accountKeysFrom(kdf: Kdf, pw: PasswordKeys): AccountKeys {
  const mk = sodium.randombytes_buf(32)
  const rk = sodium.randombytes_buf(32)
  const rec = recoveryKeys(rk)
  return {
    mk,
    kdf,
    authKey: pw.authKey,
    wrappedMk: wrapMasterKey(mk, pw.kek, 'password'),
    recoveryAuthKey: rec.authKey,
    recoveryWrappedMk: wrapMasterKey(mk, rec.wrapKey, 'recovery'),
    recoveryCode: formatRecoveryKey(rk),
  }
}

export function createAccountKeys(password: string, cost: KdfCost = DEFAULT_KDF): AccountKeys {
  const kdf = newKdf(cost)
  return accountKeysFrom(kdf, derivePasswordKeys(password, kdf))
}

/** Новый пароль: новая соль, тот же мастер-ключ. Данные не перешифровываются. */
export function newPasswordFrom(mk: Uint8Array, kdf: Kdf, pw: PasswordKeys) {
  return { kdf, authKey: pw.authKey, wrappedMk: wrapMasterKey(mk, pw.kek, 'password') }
}

export function rewrapForNewPassword(mk: Uint8Array, password: string, cost: KdfCost = DEFAULT_KDF) {
  const kdf = newKdf(cost)
  return newPasswordFrom(mk, kdf, derivePasswordKeys(password, kdf))
}

// ---------- записи ----------

export function uuidBytes(id: string): Uint8Array {
  const h = id.replace(/-/g, '')
  if (!/^[0-9a-f]{32}$/i.test(h)) throw new Error(`не UUID: ${id}`)
  return Uint8Array.from(h.match(/../g)!, (x) => parseInt(x, 16))
}

const recordKeys = new WeakMap<Uint8Array, Uint8Array>()
function recordKey(mk: Uint8Array): Uint8Array {
  let k = recordKeys.get(mk)
  if (!k) {
    k = subkey(mk, LABEL.record)
    recordKeys.set(mk, k)
  }
  return k
}

const recordAd = (id: string) => concat(Uint8Array.of(RECORD_FORMAT), uuidBytes(id))

/** версия (1) ‖ nonce (24) ‖ шифротекст JSON с тегом. id записи подписан — подменить запись нельзя. */
export function encryptRecord(mk: Uint8Array, id: string, value: unknown): Uint8Array {
  const sealed = seal(recordKey(mk), utf8.encode(JSON.stringify(value)), recordAd(id))
  return concat(Uint8Array.of(RECORD_FORMAT), sealed)
}

export function decryptRecord<T = unknown>(mk: Uint8Array, id: string, ct: Uint8Array): T {
  if (ct[0] !== RECORD_FORMAT) throw new WrongKeyError()
  return JSON.parse(fromUtf8.decode(open(recordKey(mk), ct.subarray(1), recordAd(id)))) as T
}

// ---------- base64 для API ----------

export const toB64 = (b: Uint8Array) => sodium.to_base64(b, sodium.base64_variants.ORIGINAL)
export const fromB64 = (s: string) => sodium.from_base64(s, sodium.base64_variants.ORIGINAL)

/** Ключ текстов напоминаний (SPEC.md 5.5): им устройство шифрует будильники, service worker — расшифровывает. */
export function notifyKey(mk: Uint8Array): Uint8Array {
  return subkey(mk, LABEL.notify)
}

// ---------- приглашения в группу (SPEC.md 5.9) ----------
//   секрет ссылки (32 байта, после «#» — до сервера не доходит)
//     ──BLAKE2b «invite.key»──► ключ, которым зашифрован ключ группы (sealed хранит сервер)
//     ──BLAKE2b «invite.proof»──► доказательство: сервер хранит его хеш и пускает только с ним

export function newSecret(): Uint8Array {
  return sodium.randombytes_buf(32)
}

export function inviteProof(secret: Uint8Array): Uint8Array {
  return subkey(secret, LABEL.inviteProof)
}

const inviteAd = (id: string) => concat(utf8.encode(LABEL.invite), uuidBytes(id))

export function sealInvite(secret: Uint8Array, id: string, value: unknown): Uint8Array {
  return seal(subkey(secret, LABEL.inviteKey), utf8.encode(JSON.stringify(value)), inviteAd(id))
}

export function openInvite<T = unknown>(secret: Uint8Array, id: string, sealed: Uint8Array): T {
  return JSON.parse(fromUtf8.decode(open(subkey(secret, LABEL.inviteKey), sealed, inviteAd(id)))) as T
}

/** base64 для адреса: без «+», «/» и «=». */
export const toB64Url = (b: Uint8Array) => sodium.to_base64(b, sodium.base64_variants.URLSAFE_NO_PADDING)
export const fromB64Url = (s: string) => sodium.from_base64(s, sodium.base64_variants.URLSAFE_NO_PADDING)
