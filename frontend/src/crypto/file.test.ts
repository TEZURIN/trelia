import { beforeAll, describe, expect, it } from 'vitest'

import { CHUNK, decryptFile, encryptFile, newFileKey } from './file'
import { WrongKeyError, ready } from './keys'

const ID = '01938a7e-0000-7000-8000-0000000000f1'
const OTHER = '01938a7e-0000-7000-8000-0000000000f2'
const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + 7) & 0xff)

describe('шифрование файлов', () => {
  beforeAll(() => ready())

  it('туда и обратно: пустой, меньше куска, ровно кусок, несколько кусков', () => {
    const key = newFileKey()
    for (const n of [0, 1, 1000, CHUNK, CHUNK + 1, 3 * CHUNK + 17]) {
      const data = bytes(n)
      const ct = encryptFile(key, ID, data)
      expect(ct.length).toBe(1 + 24 + n + Math.max(1, Math.ceil(n / CHUNK)) * 17)
      expect(decryptFile(key, ID, ct)).toEqual(data)
    }
  })

  it('чужой ключ, чужой id, подмена байта — ошибка', () => {
    const key = newFileKey()
    const ct = encryptFile(key, ID, bytes(5000))
    expect(() => decryptFile(newFileKey(), ID, ct)).toThrow(WrongKeyError)
    expect(() => decryptFile(key, OTHER, ct)).toThrow(WrongKeyError)
    const bad = ct.slice()
    bad[100] ^= 1
    expect(() => decryptFile(key, ID, bad)).toThrow(WrongKeyError)
  })

  it('обрезанный файл и лишние куски не принимаются', () => {
    const key = newFileKey()
    const ct = encryptFile(key, ID, bytes(2 * CHUNK + 10))
    // Отрезан последний кусок: оставшиеся расшифровываются, но нет TAG_FINAL.
    expect(() => decryptFile(key, ID, ct.subarray(0, 1 + 24 + 2 * (CHUNK + 17)))).toThrow(WrongKeyError)
    const one = encryptFile(key, ID, bytes(10))
    const glued = new Uint8Array(one.length + 30)
    glued.set(one)
    expect(() => decryptFile(key, ID, glued)).toThrow(WrongKeyError)
  })

  it('два шифрования одного файла различаются', () => {
    const key = newFileKey()
    expect(encryptFile(key, ID, bytes(100))).not.toEqual(encryptFile(key, ID, bytes(100)))
  })
})
