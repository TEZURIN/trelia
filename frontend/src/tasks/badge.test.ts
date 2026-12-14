import { describe, expect, it } from 'vitest'

import { badgeCount } from './badge'
import type { Task } from './lists'

const t = (id: string, f: Partial<Task>): Task => ({ id, title: id, priority: 4, ...f })

describe('число на значке', () => {
  it('просроченные и на сегодня; без срока, завтрашние, выполненные и подзадачи — не считаются', () => {
    const tasks = [
      t('вчера', { due_date: '2026-12-02' }),
      t('сегодня', { due_date: '2026-12-03' }),
      t('завтра', { due_date: '2026-12-04' }),
      t('без срока', {}),
      t('сделано', { due_date: '2026-12-03', done_at: '2026-12-03T10:00:00Z' }),
      t('подзадача', { due_date: '2026-12-03', parent_id: 'сегодня' }),
    ]
    expect(badgeCount(tasks, '2026-12-03')).toBe(2)
    expect(badgeCount([], '2026-12-03')).toBe(0)
  })
})
