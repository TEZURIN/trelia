// Будильники из задач (SPEC.md 5.5): время задачи и утренняя сводка; текст шифруется ключом устройства.
import { beforeAll, describe, expect, it } from 'vitest'

import type { Task } from '../tasks/lists'
import { computeAlarms } from './alarms'
import { openAlarm, sealAlarm } from './seal'

beforeAll(() => {
  process.env.TZ = 'Europe/Moscow'
})
const at = (s: string) => Date.parse(s)
const task = (p: Partial<Task>): Task => ({ id: `0190a000-0000-7000-8000-${String(Math.random()).slice(2, 14).padEnd(12, '0')}`, title: 'Задача', priority: 4, ...p })
const NOW = at('2026-12-01T08:00:00+03:00')

describe('computeAlarms', () => {
  it('задача со временем — будильник в это время по местному времени', () => {
    const t = task({ title: 'Позвонить врачу', due_date: '2026-12-02', due_time: '09:00' })
    const [a] = computeAlarms([t], { now: NOW, digestTime: null, mainCurrency: 'RUB' })
    expect(a).toMatchObject({ fireAt: at('2026-12-02T09:00:00+03:00'), title: 'Позвонить врачу', url: '/tasks', tag: t.id })
  })

  it('без времени, выполненные, прошедшие и слишком далёкие — без будильника', () => {
    const list = [
      task({ due_date: '2026-12-02' }),
      task({ due_date: '2026-12-02', due_time: '10:00', done_at: '2026-12-01T05:00:00Z' }),
      task({ due_date: '2026-11-30', due_time: '10:00' }),
      task({ due_date: '2027-06-01', due_time: '10:00' }),
    ]
    expect(computeAlarms(list, { now: NOW, digestTime: null, mainCurrency: 'RUB' })).toEqual([])
  })

  it('только что наступившее (в пределах 5 минут) ещё отправляется — сервер пришлёт сразу', () => {
    const t = task({ due_date: '2026-12-01', due_time: '07:57' })
    expect(computeAlarms([t], { now: NOW, digestTime: null, mainCurrency: 'RUB' })).toHaveLength(1)
  })

  it('платёж — сумма в тексте', () => {
    const t = task({ title: 'Интернет', due_date: '2026-12-05', due_time: '10:00', amount: 60000, currency: 'RUB' })
    expect(computeAlarms([t], { now: NOW, digestTime: null, mainCurrency: 'RUB' })[0].body).toMatch(/Платёж 600\s₽/)
  })

  it('утренняя сводка: дни, на которые что-то есть; сегодня — с просроченными', () => {
    const list = [
      task({ title: 'Отчёт', due_date: '2026-11-29' }),
      task({ title: 'Аптека', due_date: '2026-12-01' }),
      task({ title: 'Кредит', due_date: '2026-12-03', amount: 249000, currency: 'RUB' }),
    ]
    const alarms = computeAlarms(list, { now: NOW, digestTime: '09:00', mainCurrency: 'RUB' })
    expect(alarms.map((a) => a.fireAt)).toEqual([at('2026-12-01T09:00:00+03:00'), at('2026-12-03T09:00:00+03:00')])
    expect(alarms[0]).toMatchObject({ title: 'На сегодня: 2 задачи', url: '/' })
    expect(alarms[0].body).toContain('Отчёт')
    expect(alarms[0].body).toContain('Аптека')
    expect(alarms[1].body).toMatch(/Кредит — 2\s490\s₽/)
  })

  it('id будильника постоянен для той же задачи и времени и меняется с временем', () => {
    const t = task({ due_date: '2026-12-02', due_time: '09:00' })
    const a = computeAlarms([t], { now: NOW, digestTime: null, mainCurrency: 'RUB' })[0].id
    expect(computeAlarms([t], { now: NOW + 1000, digestTime: null, mainCurrency: 'RUB' })[0].id).toBe(a)
    expect(computeAlarms([{ ...t, due_time: '09:30' }], { now: NOW, digestTime: null, mainCurrency: 'RUB' })[0].id).not.toBe(a)
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('шифрование будильника', () => {
  const key = new Uint8Array(32).fill(7)
  const id = '0190a000-0000-7000-8000-000000000001'

  it('открывается тем же ключом и id; другой id или ключ — нет', async () => {
    const sealed = await sealAlarm(key, id, { t: 'Позвонить врачу', b: 'в 09:00', u: '/tasks', g: 'x' })
    expect(sealed.length).toBeLessThan(1024)
    expect(await openAlarm(key, id, sealed)).toEqual({ t: 'Позвонить врачу', b: 'в 09:00', u: '/tasks', g: 'x' })
    await expect(openAlarm(key, '0190a000-0000-7000-8000-000000000002', sealed)).rejects.toThrow()
    await expect(openAlarm(new Uint8Array(32).fill(8), id, sealed)).rejects.toThrow()
  })

  it('длинный текст обрезается, чтобы влезть в push', async () => {
    const sealed = await sealAlarm(key, id, { t: 'Я'.repeat(500), b: 'б'.repeat(2000), u: '/', g: '' })
    expect(sealed.length).toBeLessThanOrEqual(1024)
  })
})
