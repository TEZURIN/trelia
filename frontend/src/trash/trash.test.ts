// Корзина (SPEC.md 5.x): удалённые задачи, заметки и операции — 30 дней, потом содержимое стирается.
import { describe, expect, it } from 'vitest'

import { newState } from '../notes/ydoc'
import { type Obj, merge } from '../sync/merge'
import { TRASH_DAYS, daysLeft, deletedAt, expired, purgePatch, restoreIds, trashItems } from './trash'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-02T12:00:00Z')
const clk = (ms: number) => `${String(ms).padStart(15, '0')}:0000:dev`
const obj = (id: string, type: string, data: Record<string, unknown>, deletedMs?: number): Obj => ({
  id,
  type,
  data: { ...data, ...(deletedMs !== undefined ? { deleted: true } : {}) },
  clock: { title: clk(NOW - 40 * DAY), ...(deletedMs !== undefined ? { deleted: clk(deletedMs) } : {}) },
})

const ROWS = [
  obj('t1', 'task', { title: 'Купить плитку' }, NOW - DAY),
  obj('t1a', 'task', { title: 'Белая', parent_id: 't1' }, NOW - DAY + 50), // удалена вместе с родителем — не отдельно
  obj('t2a', 'task', { title: 'Отдельно удалённая подзадача', parent_id: 't2' }, NOW - 2 * DAY),
  obj('t2', 'task', { title: 'Живая задача' }),
  obj('n1', 'note', { title: 'Старая', text: '…' }, NOW - (TRASH_DAYS + 1) * DAY), // срок вышел
  obj('n2', 'note', { title: 'План', text: 'кухня' }, NOW - 3 * DAY),
  obj('x1', 'txn', { amount: 500, kind: 'expense' }, NOW - 1000),
  obj('p1', 'txn', { purged: true }, NOW - 5 * DAY), // уже стёрта
  obj('c1', 'category', { name: 'Кафе' }, NOW - DAY), // не корзина
]

describe('корзина', () => {
  it('время удаления — по отметке часов поля deleted', () => {
    expect(deletedAt(ROWS[0])).toBe(NOW - DAY)
    expect(deletedAt(ROWS[3])).toBeNull()
  })

  it('задачи, заметки и операции за 30 дней, свежие первыми; подзадачи, удалённые с родителем, — внутри него', () => {
    expect(trashItems(ROWS, NOW).map((i) => i.obj.id)).toEqual(['x1', 't1', 't2a', 'n2'])
  })

  it('сколько дней осталось', () => {
    expect(daysLeft(NOW - DAY, NOW)).toBe(29)
    expect(daysLeft(NOW - 1000, NOW)).toBe(30)
    expect(daysLeft(NOW - 29.5 * DAY, NOW)).toBe(1)
  })

  it('вернуть задачу — вместе с подзадачами, удалёнными заодно', () => {
    expect(restoreIds(ROWS, ROWS[0]).sort()).toEqual(['t1', 't1a'])
    expect(restoreIds(ROWS, ROWS[2])).toEqual(['t2a'])
  })

  it('срок вышел — стереть (и подзадачи стираются вместе с задачей)', () => {
    expect(expired(ROWS, NOW).map((o) => o.id)).toEqual(['n1'])
    expect(expired(ROWS, NOW + 30 * DAY).map((o) => o.id).sort()).toEqual(['n1', 'n2', 't1', 't1a', 't2a', 'x1'])
  })

  it('стирание — все поля пустые, остаётся только «удалено, стёрто»', () => {
    expect(purgePatch({ title: 'План', text: 'кухня', body_y: 'AAA', deleted: true })).toEqual({ title: null, text: null, body_y: null, deleted: true, purged: true })
  })

  it('стёртая заметка не воскресает от старой копии текста с другого устройства', () => {
    const old: Obj = { id: 'n', type: 'note', data: { body_y: newState('секрет'), text: 'секрет', deleted: true }, clock: { body_y: clk(NOW - DAY), text: clk(NOW - DAY), deleted: clk(NOW - DAY) } }
    const purged: Obj = { id: 'n', type: 'note', data: purgePatch(old.data), clock: { body_y: clk(NOW), text: clk(NOW), deleted: clk(NOW), purged: clk(NOW) } }
    for (const m of [merge(old, purged), merge(purged, old)]) expect(m.data).toMatchObject({ body_y: null, text: null, purged: true })
  })
})
