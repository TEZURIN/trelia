// Блокировка приложения кодом (SPEC.md 5.8): код хранится только хешем, ошибки копятся с паузами,
// после ухода из приложения — блокировка по выбранному времени.
import { beforeEach, describe, expect, it } from 'vitest'

import { db } from '../db'
import { disableLock, enableLock, getLock, lockDue, verifyPin, waitFor } from './lock'

const T0 = Date.parse('2026-12-02T12:00:00Z')

describe('блокировка кодом', () => {
  beforeEach(async () => {
    await db.meta.clear()
  })

  it('верный код открывает, неверный — нет; сам код не хранится', async () => {
    await enableLock('2580')
    expect(JSON.stringify(await getLock())).not.toContain('2580')
    expect(await verifyPin('2580', T0)).toEqual({ ok: true })
    expect(await verifyPin('0000', T0)).toMatchObject({ ok: false, failures: 1 })
  })

  it('с пятой ошибки — пауза; во время паузы не проверяется даже верный код; верный после паузы сбрасывает счёт', async () => {
    await enableLock('2580')
    for (let i = 1; i <= 4; i++) expect(await verifyPin('1111', T0)).toEqual({ ok: false, failures: i })
    expect(await verifyPin('1111', T0)).toEqual({ ok: false, failures: 5, wait: 30_000 })
    expect(await verifyPin('2580', T0 + 10_000)).toEqual({ ok: false, failures: 5, wait: 20_000 })
    expect(await verifyPin('2580', T0 + 30_000)).toEqual({ ok: true })
    expect(await verifyPin('1111', T0 + 31_000)).toEqual({ ok: false, failures: 1 })
  })

  it('паузы растут: 30 с, 1, 2, 5 мин, дальше по 15 мин', () => {
    expect([4, 5, 6, 7, 8, 9, 20].map(waitFor)).toEqual([0, 30_000, 60_000, 120_000, 300_000, 900_000, 900_000])
  })

  it('выключение убирает код', async () => {
    await enableLock('2580')
    await disableLock()
    expect(await getLock()).toBeUndefined()
  })

  it('когда блокировать после ухода из приложения', () => {
    expect(lockDue(null, T0, 60)).toBe(false)
    expect(lockDue(T0, T0, 0)).toBe(true)
    expect(lockDue(T0, T0 + 59_000, 60)).toBe(false)
    expect(lockDue(T0, T0 + 60_000, 60)).toBe(true)
  })
})

describe('окно Face ID — не уход из приложения', () => {
  it('уход в фон при открытом замке или сразу после разблокировки не считается', async () => {
    const { countsAsLeave } = await import('./state')
    expect(countsAsLeave(true, T0, 0)).toBe(false) // замок на экране, поверх — системное окно проверки
    expect(countsAsLeave(false, T0 + 500, T0)).toBe(false) // окно Face ID ещё закрывается
    expect(countsAsLeave(false, T0 + 2500, T0)).toBe(true) // а это уже настоящий уход
  })
})
