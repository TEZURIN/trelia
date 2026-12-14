// Шифрование вложений (SPEC.md 5.2). У каждого файла свой случайный ключ; он лежит внутри зашифрованной
// записи вложения, поэтому файл открывается только вместе с ней. Файл режется на куски по 64 КиБ
// (secretstream XChaCha20-Poly1305): подменить, переставить или отрезать кусок нельзя — последний
// помечен TAG_FINAL. AD каждого куска = версия ‖ id: файл нельзя выдать за другое вложение.
//
//   версия (1) ‖ заголовок (24) ‖ кусок₁ (≤64 КиБ + 17) ‖ … ‖ кусокₙ (TAG_FINAL)
import sodium from 'libsodium-wrappers-sumo'

import { WrongKeyError, concat, uuidBytes } from './keys'

const FILE_FORMAT = 1
export const CHUNK = 64 * 1024

export function newFileKey(): Uint8Array {
  return sodium.crypto_secretstream_xchacha20poly1305_keygen()
}

const fileAd = (id: string) => concat(Uint8Array.of(FILE_FORMAT), uuidBytes(id))

export function encryptFile(key: Uint8Array, id: string, data: Uint8Array): Uint8Array {
  const ad = fileAd(id)
  const { state, header } = sodium.crypto_secretstream_xchacha20poly1305_init_push(key)
  const chunks = Math.max(1, Math.ceil(data.length / CHUNK))
  const out = new Uint8Array(1 + header.length + data.length + chunks * sodium.crypto_secretstream_xchacha20poly1305_ABYTES)
  out[0] = FILE_FORMAT
  out.set(header, 1)
  let pos = 1 + header.length
  for (let i = 0; i < chunks; i++) {
    const last = i === chunks - 1
    const tag = last ? sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL : sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE
    const c = sodium.crypto_secretstream_xchacha20poly1305_push(state, data.subarray(i * CHUNK, (i + 1) * CHUNK), ad, tag)
    out.set(c, pos)
    pos += c.length
  }
  return out
}

export function decryptFile(key: Uint8Array, id: string, ct: Uint8Array): Uint8Array {
  const H = sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES
  const A = sodium.crypto_secretstream_xchacha20poly1305_ABYTES
  if (ct[0] !== FILE_FORMAT || ct.length < 1 + H + A) throw new WrongKeyError()
  const ad = fileAd(id)
  let state
  try {
    state = sodium.crypto_secretstream_xchacha20poly1305_init_pull(ct.subarray(1, 1 + H), key)
  } catch {
    throw new WrongKeyError()
  }
  const parts: Uint8Array[] = []
  let pos = 1 + H
  let final = false
  while (pos < ct.length) {
    if (final) throw new WrongKeyError() // данные после последнего куска
    const end = Math.min(ct.length, pos + CHUNK + A)
    let r: { message: Uint8Array; tag: number } | false
    try {
      r = sodium.crypto_secretstream_xchacha20poly1305_pull(state, ct.subarray(pos, end), ad)
    } catch {
      throw new WrongKeyError()
    }
    if (!r) throw new WrongKeyError()
    parts.push(r.message)
    final = r.tag === sodium.crypto_secretstream_xchacha20poly1305_TAG_FINAL
    pos = end
  }
  if (!final) throw new WrongKeyError() // файл обрезан
  return concat(...parts)
}
