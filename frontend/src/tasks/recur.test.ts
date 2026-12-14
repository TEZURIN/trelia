import { describe, expect, it } from 'vitest'

import { completeRecurring, describeRecurrence, nextDue } from './recur'

describe('следующий срок', () => {
  it('каждый день / неделю по дням / месяц по числу / год', () => {
    expect(nextDue({ kind: 'daily' }, '2026-12-01')).toBe('2026-12-02')
    // пн=1 … вс=7; 2026-12-02 — среда
    expect(nextDue({ kind: 'weekly', days: [1, 3, 5] }, '2026-12-02')).toBe('2026-12-04')
    expect(nextDue({ kind: 'weekly', days: [1, 3, 5] }, '2026-12-04')).toBe('2026-12-07')
    expect(nextDue({ kind: 'monthly', day: 5 }, '2026-12-05')).toBe('2027-01-05')
    expect(nextDue({ kind: 'monthly', day: 31 }, '2027-01-31')).toBe('2027-02-28') // нет 31-го — последний день
    expect(nextDue({ kind: 'monthly', day: 31 }, '2027-02-28')).toBe('2027-03-31') // и потом снова 31-е
    expect(nextDue({ kind: 'yearly' }, '2028-02-29')).toBe('2029-02-28')
  })

  it('«каждые N дней после выполнения» считается от дня отметки', () => {
    expect(nextDue({ kind: 'after', days: 10 }, '2026-12-01', '2026-12-05')).toBe('2026-12-15')
  })
})

describe('отметка повторяющейся задачи', () => {
  it('обычная задача, отмеченная с опозданием, переезжает на ближайший будущий срок', () => {
    const r = completeRecurring({ due_date: '2026-11-20', recurrence: { kind: 'daily' } }, '2026-12-01')
    expect(r).toEqual({ next: '2026-12-02', finished: false, paid: 0 })
  })

  it('платёж сдвигается ровно на один период — пропущенные платят по очереди', () => {
    const t = { due_date: '2026-10-05', recurrence: { kind: 'monthly', day: 5 } as const, amount: 60000 }
    expect(completeRecurring(t, '2026-12-01')).toEqual({ next: '2026-11-05', finished: false, paid: 1 })
  })

  it('число платежей: после последнего задача закрывается', () => {
    const t = { due_date: '2026-12-15', recurrence: { kind: 'monthly', day: 15 } as const, amount: 249000, end: { mode: 'count' as const, count: 12 }, paid: 11 }
    expect(completeRecurring(t, '2026-12-15')).toEqual({ next: null, finished: true, paid: 12 })
    expect(completeRecurring({ ...t, paid: 3 }, '2026-12-15')).toEqual({ next: '2027-01-15', finished: false, paid: 4 })
  })

  it('до даты: следующий срок позже даты окончания — задача закрывается', () => {
    const t = { due_date: '2027-08-15', recurrence: { kind: 'monthly', day: 15 } as const, end: { mode: 'date' as const, until: '2027-08-31' } }
    expect(completeRecurring(t, '2027-08-15')).toEqual({ next: null, finished: true, paid: 0 })
  })
})

describe('описание повтора по-русски', () => {
  it('коротко, как в списке задач', () => {
    expect(describeRecurrence({ kind: 'daily' })).toBe('каждый день')
    expect(describeRecurrence({ kind: 'weekly', days: [1, 3, 5] })).toBe('пн, ср, пт')
    expect(describeRecurrence({ kind: 'weekly', days: [1, 2, 3, 4, 5] })).toBe('по будням')
    expect(describeRecurrence({ kind: 'weekly', days: [6] })).toBe('каждую сб')
    expect(describeRecurrence({ kind: 'weekly', days: [1] })).toBe('каждый пн')
    expect(describeRecurrence({ kind: 'weekly', days: [7] })).toBe('каждое вс')
    expect(describeRecurrence({ kind: 'monthly', day: 5 })).toBe('5 числа')
    expect(describeRecurrence({ kind: 'yearly' })).toBe('каждый год')
    expect(describeRecurrence({ kind: 'after', days: 3 })).toBe('через 3 дня после выполнения')
  })
})

describe('29 февраля каждый год (QA 2026-12-05, №13)', () => {
  it('в невисокосный год — 28-е, в високосный — снова 29-е', () => {
    const r = { kind: 'yearly' as const, day: 29 }
    const seq = ['2028-02-29']
    for (let i = 0; i < 4; i++) seq.push(nextDue(r, seq.at(-1)!))
    expect(seq).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
  })
  it('через выполнение задачи — то же самое', () => {
    let t = { due_date: '2028-02-29', recurrence: { kind: 'yearly' as const, day: 29 } }
    const dates = []
    for (let i = 0; i < 4; i++) {
      const { next } = completeRecurring(t, t.due_date)
      dates.push(next)
      t = { ...t, due_date: next! }
    }
    expect(dates).toEqual(['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'])
  })
})
