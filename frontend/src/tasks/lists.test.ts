import { describe, expect, it } from 'vitest'

import { type Task, dueInRange, groupUpcoming, paymentsInRange, splitToday } from './lists'

const t = (id: string, f: Partial<Task> = {}): Task => ({ id, title: id, priority: 4, ...f })

describe('списки задач', () => {
  it('«Сегодня»: просроченные отдельно, затем сегодняшние по приоритету и времени; выполненные и без срока — мимо', () => {
    const tasks = [
      t('a', { due_date: '2026-12-01', priority: 3 }),
      t('b', { due_date: '2026-11-28' }),
      t('c', { due_date: '2026-12-01', priority: 1, due_time: '18:00' }),
      t('d', { due_date: '2026-12-01', priority: 1, due_time: '09:00' }),
      t('e', { due_date: '2026-12-01', done_at: '2026-12-01T10:00:00Z' }),
      t('f'),
      t('g', { due_date: '2026-12-02' }),
      t('h', { due_date: '2026-12-01', parent_id: 'a' }), // подзадача — внутри родителя
    ]
    const r = splitToday(tasks, '2026-12-01')
    expect(r.overdue.map((x) => x.id)).toEqual(['b'])
    expect(r.today.map((x) => x.id)).toEqual(['d', 'c', 'a'])
  })

  it('«Предстоящее»: 7 дней по дням, пустые дни пропускаются', () => {
    const tasks = [t('x', { due_date: '2026-12-03' }), t('y', { due_date: '2026-12-01' }), t('z', { due_date: '2026-12-09' })]
    expect(groupUpcoming(tasks, '2026-12-01', 7)).toEqual([
      { date: '2026-12-01', tasks: [tasks[1]] },
      { date: '2026-12-03', tasks: [tasks[0]] },
    ])
  })

  it('к оплате за месяц: повторы внутри месяца и правило окончания учитываются', () => {
    const tasks = [
      t('net', { due_date: '2026-12-05', amount: 60000, currency: 'RUB', recurrence: { kind: 'monthly', day: 5 } }),
      t('gym', { due_date: '2026-12-02', amount: 50000, currency: 'RUB', recurrence: { kind: 'weekly', days: [3] } }), // ср: 2, 9, 16, 23, 30
      t('loan', { due_date: '2026-12-15', amount: 249000, currency: 'RUB', recurrence: { kind: 'monthly', day: 15 }, end: { mode: 'count', count: 12 }, paid: 11 }),
      t('old', { due_date: '2026-11-20', amount: 1000, currency: 'RUB' }), // просрочен — тоже к оплате
      t('usd', { due_date: '2026-12-10', amount: 500, currency: 'USD' }),
      t('done', { due_date: '2026-12-07', amount: 7000, currency: 'RUB', done_at: '2026-12-01T00:00:00Z' }),
    ]
    expect(dueInRange(tasks, '2026-12-01', '2026-12-31', 'RUB', '2026-12-01')).toBe(60000 + 5 * 50000 + 249000 + 1000)
    expect(dueInRange(tasks, '2027-01-01', '2027-01-31', 'RUB', '2026-12-01')).toBe(60000 + 4 * 50000) // кредит закончился
    // Платёж в долларах входит по курсу, если он известен.
    const vpn: Task = { id: 'vpn', title: 'VPN', priority: 4, due_date: '2026-12-10', amount: 500, currency: 'USD' }
    const fx = { date: '2026-12-01', base: 'USD' as const, rates: { USD: 1, RUB: 80 }, sources: [] }
    expect(dueInRange([vpn], '2026-12-01', '2026-12-31', 'RUB', '2026-12-01', fx)).toBe(40000)
    expect(dueInRange([vpn], '2026-12-01', '2026-12-31', 'RUB', '2026-12-01')).toBe(0)
  })

  it('платежи периода списком по датам — для карточки «К оплате» в «Деньгах»', () => {
    const tasks = [
      t('net', { title: 'Интернет', due_date: '2026-12-05', amount: 60000, currency: 'RUB', recurrence: { kind: 'monthly', day: 5 } }),
      t('old', { title: 'Штраф', due_date: '2026-11-20', amount: 1000, currency: 'RUB' }),
      t('gym', { title: 'Зал', due_date: '2026-12-16', amount: 50000, currency: 'RUB', recurrence: { kind: 'weekly', days: [3] } }),
    ]
    const list = paymentsInRange(tasks, '2026-12-01', '2026-12-31', 'RUB', '2026-12-01')
    expect(list.map((p) => [p.task.id, p.date, p.amount])).toEqual([
      ['old', '2026-11-20', 1000],
      ['net', '2026-12-05', 60000],
      ['gym', '2026-12-16', 50000],
      ['gym', '2026-12-23', 50000],
      ['gym', '2026-12-30', 50000],
    ])
    expect(list.reduce((n, p) => n + p.amount, 0)).toBe(dueInRange(tasks, '2026-12-01', '2026-12-31', 'RUB', '2026-12-01'))
  })
})
