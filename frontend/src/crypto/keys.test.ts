import { describe, expect, it } from 'vitest'

import {
  WrongKeyError,
  createAccountKeys,
  decryptRecord,
  derivePasswordKeys,
  encryptRecord,
  formatRecoveryKey,
  parseRecoveryKey,
  ready,
  recoveryKeys,
  rewrapForNewPassword,
  unwrapMasterKey,
} from './keys'

// Дешёвые параметры для тестов (нижняя граница сервера: t=2, m=19 МиБ).
const FAST = { ops: 2, mem: 19 * 1024 * 1024 }
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
const ID = '01938a7e-0000-7000-8000-000000000001'

describe('ключи из пароля', () => {
  it('совпадают с независимой реализацией Argon2id (node:crypto)', async () => {
    await ready()
    const salt = new Uint8Array(16).fill(1)
    const { kek, authKey } = derivePasswordKeys('correct horse', { salt, ...FAST })
    // Эталон посчитан node:crypto.argon2Sync('argon2id', { message: 'correct horse', nonce: 0x01×16,
    // parallelism: 1, tagLength: 64, memory: 19456 КиБ, passes: 2 }) — другая реализация, не libsodium.
    expect(hex(kek) + hex(authKey)).toBe(ARGON2_VECTOR)
  })

  it('пароль и соль меняют ключи', async () => {
    await ready()
    const salt = new Uint8Array(16).fill(1)
    const a = derivePasswordKeys('пароль', { salt, ...FAST })
    expect(hex(derivePasswordKeys('пароль', { salt, ...FAST }).authKey)).toBe(hex(a.authKey))
    expect(hex(derivePasswordKeys('пароль!', { salt, ...FAST }).authKey)).not.toBe(hex(a.authKey))
    expect(hex(derivePasswordKeys('пароль', { salt: new Uint8Array(16).fill(2), ...FAST }).authKey)).not.toBe(hex(a.authKey))
    expect(hex(a.kek)).not.toBe(hex(a.authKey))
  })
})

describe('аккаунт', () => {
  it('регистрация даёт всё, что ждёт сервер, и мастер-ключ открывается паролем', async () => {
    await ready()
    const acc = createAccountKeys('секрет-123', FAST)
    expect(acc.kdf.salt).toHaveLength(16)
    expect(acc.authKey).toHaveLength(32)
    expect(acc.wrappedMk).toHaveLength(72)
    expect(acc.recoveryWrappedMk).toHaveLength(72)
    expect(acc.recoveryAuthKey).toHaveLength(32)

    const { kek, authKey } = derivePasswordKeys('секрет-123', acc.kdf)
    expect(hex(authKey)).toBe(hex(acc.authKey))
    expect(hex(unwrapMasterKey(acc.wrappedMk, kek, 'password'))).toBe(hex(acc.mk))
    expect(() => unwrapMasterKey(acc.wrappedMk, derivePasswordKeys('другой', acc.kdf).kek, 'password')).toThrow(WrongKeyError)
  })

  it('ключ восстановления открывает тот же мастер-ключ', async () => {
    await ready()
    const acc = createAccountKeys('секрет-123', FAST)
    const rk = parseRecoveryKey(acc.recoveryCode)
    expect(rk).not.toBeNull()
    const rec = recoveryKeys(rk!)
    expect(hex(rec.authKey)).toBe(hex(acc.recoveryAuthKey))
    expect(hex(unwrapMasterKey(acc.recoveryWrappedMk, rec.wrapKey, 'recovery'))).toBe(hex(acc.mk))
    // Обёртки не взаимозаменяемы: метка разная.
    expect(() => unwrapMasterKey(acc.recoveryWrappedMk, rec.wrapKey, 'password')).toThrow(WrongKeyError)
  })

  it('после смены пароля старые записи читаются, старый пароль не подходит', async () => {
    await ready()
    const acc = createAccountKeys('старый', FAST)
    const ct = encryptRecord(acc.mk, ID, { type: 'note', title: 'Привет' })

    const next = rewrapForNewPassword(acc.mk, 'новый', FAST)
    const { kek } = derivePasswordKeys('новый', next.kdf)
    const mk = unwrapMasterKey(next.wrappedMk, kek, 'password')
    expect(decryptRecord(mk, ID, ct)).toEqual({ type: 'note', title: 'Привет' })
    expect(hex(next.kdf.salt)).not.toBe(hex(acc.kdf.salt))
    expect(() => unwrapMasterKey(next.wrappedMk, derivePasswordKeys('старый', next.kdf).kek, 'password')).toThrow(WrongKeyError)
  })
})

describe('код восстановления', () => {
  it('читается с ошибками регистра, пробелами и похожими буквами, но ловит опечатку', async () => {
    await ready()
    const rk = new Uint8Array(32).map((_, i) => i * 7)
    const code = formatRecoveryKey(rk)
    expect(code).toMatch(/^([0-9A-Z]{4}-){13}[0-9A-Z]{4}$/)
    expect(hex(parseRecoveryKey(code)!)).toBe(hex(rk))
    const sloppy = code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')
    expect(hex(parseRecoveryKey(sloppy)!)).toBe(hex(rk))

    const pos = 10
    const typo = code.slice(0, pos) + (code[pos] === 'A' ? 'B' : 'A') + code.slice(pos + 1)
    expect(parseRecoveryKey(typo)).toBeNull()
    expect(parseRecoveryKey(code.slice(0, -5))).toBeNull()
  })
})

describe('записи', () => {
  it('шифруются в формат, который принимает сервер, и не открываются под чужим id', async () => {
    await ready()
    const acc = createAccountKeys('x', FAST)
    const ct = encryptRecord(acc.mk, ID, { type: 'txn', amount: 25000 })
    expect(ct[0]).toBe(1) // версия формата
    expect(ct.length).toBeGreaterThanOrEqual(1 + 24 + 16)
    expect(decryptRecord(acc.mk, ID, ct)).toEqual({ type: 'txn', amount: 25000 })
    // Сервер не может подменить одну запись другой: id входит в подпись.
    expect(() => decryptRecord(acc.mk, '01938a7e-0000-7000-8000-000000000002', ct)).toThrow(WrongKeyError)
    const tampered = ct.slice()
    tampered[30] ^= 1
    expect(() => decryptRecord(acc.mk, ID, tampered)).toThrow(WrongKeyError)
    const other = createAccountKeys('x', FAST)
    expect(() => decryptRecord(other.mk, ID, ct)).toThrow(WrongKeyError)
  })

  it('одинаковые данные дают разный шифротекст', async () => {
    await ready()
    const acc = createAccountKeys('x', FAST)
    expect(hex(encryptRecord(acc.mk, ID, { a: 1 }))).not.toBe(hex(encryptRecord(acc.mk, ID, { a: 1 })))
  })
})

const ARGON2_VECTOR =
  '758f813c2e455b1a606c3fea86cc536a1a2111b0acb9677bb4d9d6dc635e1a05a43c7ae8450be8f3452fcd8ac6df94f2be4b90f70813b4e14035bae678087b3c'
