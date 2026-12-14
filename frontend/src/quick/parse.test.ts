// Быстрый ввод (SPEC.md 2.4.1): разбор фразы на устройстве — тип, сумма, дата, повтор, теги.
import { describe, expect, it } from 'vitest'

import { DEFAULT_CATEGORIES } from '../money/palette'
import { type ParseCtx, parseQuick } from './parse'

const cat = (name: string, kind = 'expense') => DEFAULT_CATEGORIES.find((c) => c.name === name && c.kind === kind)!.id
// 2026-12-01 — вторник.
const ctx: ParseCtx = { today: '2026-12-01', mainCurrency: 'RUB', categories: DEFAULT_CATEGORIES, projects: [{ id: 'p1', name: 'Ремонт', color: 'blue', order: 0 }], hints: [], now: Date.parse('2026-12-01T10:00:00Z') }

describe('parseQuick', () => {
  it('«кофе 250» — расход 250 ₽ в «Кафе»', () => {
    const p = parseQuick('кофе 250', ctx)
    expect(p).toMatchObject({ kind: 'expense', amount: 25000, currency: 'RUB', category_id: cat('Кафе'), title: 'Кофе' })
  })

  it('«+50000 зарплата» — доход в «Зарплату»', () => {
    expect(parseQuick('+50000 зарплата', ctx)).toMatchObject({ kind: 'income', amount: 5000000, category_id: cat('Зарплата', 'income'), title: 'Зарплата' })
  })

  it('дробная сумма, «к» и валюта', () => {
    expect(parseQuick('такси 349,50', ctx)).toMatchObject({ kind: 'expense', amount: 34950, category_id: cat('Транспорт') })
    expect(parseQuick('ноутбук 1.5к', ctx)).toMatchObject({ amount: 150000 })
    expect(parseQuick('сувенир 12$', ctx)).toMatchObject({ amount: 1200, currency: 'USD' })
    expect(parseQuick('отель €80', ctx)).toMatchObject({ amount: 8000, currency: 'EUR' })
  })

  it('сумма с пробелами между тысячами: «35 000», «1 500,50», неразрывный пробел', () => {
    expect(parseQuick('аренда 35 000', ctx)).toMatchObject({ kind: 'expense', amount: 3500000, title: 'Аренда' })
    expect(parseQuick('+60 000 зарплата', ctx)).toMatchObject({ kind: 'income', amount: 6000000, title: 'Зарплата' })
    expect(parseQuick('отель 1 500,50 €', ctx)).toMatchObject({ amount: 150050, currency: 'EUR', title: 'Отель' })
    expect(parseQuick('ноутбук 120\u00a0000 ₽', ctx)).toMatchObject({ amount: 12000000, title: 'Ноутбук' })
    expect(parseQuick('ремонт 1 250 000', ctx)).toMatchObject({ amount: 125000000, title: 'Ремонт' })
    expect(parseQuick('аренда 35 000 каждое 5 число', ctx)).toMatchObject({ kind: 'task', amount: 3500000, recurrence: { kind: 'monthly', day: 5 } })
  })

  it('пробел не склеивает числа, если после него не ровно три цифры', () => {
    expect(parseQuick('кофе 250 2 шт', ctx)).toMatchObject({ amount: 25000 })
    expect(parseQuick('кофе 2 5000', ctx)).toMatchObject({ amount: 200 })
  })

  it('«завтра в 9 позвонить врачу !1 #здоровье» — задача с датой, временем, приоритетом и тегом', () => {
    const p = parseQuick('завтра в 9 позвонить врачу !1 #здоровье', ctx)
    expect(p).toMatchObject({ kind: 'task', title: 'Позвонить врачу', due_date: '2026-12-02', due_time: '09:00', priority: 1, tags: ['здоровье'] })
    expect(p.amount).toBeUndefined()
  })

  it('даты по-русски', () => {
    expect(parseQuick('сегодня полить цветы', ctx).due_date).toBe('2026-12-01')
    expect(parseQuick('послезавтра отчёт', ctx).due_date).toBe('2026-12-03')
    expect(parseQuick('в пт забрать посылку', ctx).due_date).toBe('2026-12-04')
    expect(parseQuick('во вторник созвон', ctx).due_date).toBe('2026-12-08') // сегодня вторник — значит следующий
    expect(parseQuick('в субботу на дачу в 18:30', ctx)).toMatchObject({ due_date: '2026-12-05', due_time: '18:30', title: 'На дачу' })
    expect(parseQuick('5 дек сдать проект', ctx).due_date).toBe('2026-12-05')
    expect(parseQuick('15 января продлить полис', ctx).due_date).toBe('2027-01-15')
  })

  it('«интернет 600 каждое 5 число» — регулярный платёж', () => {
    const p = parseQuick('интернет 600 каждое 5 число', ctx)
    expect(p).toMatchObject({ kind: 'task', title: 'Интернет', amount: 60000, recurrence: { kind: 'monthly', day: 5 }, due_date: '2026-12-05', category_id: cat('Связь') })
  })

  it('повторы', () => {
    expect(parseQuick('каждый день зарядка', ctx)).toMatchObject({ kind: 'task', recurrence: { kind: 'daily' }, due_date: '2026-12-01', title: 'Зарядка' })
    expect(parseQuick('вынести мусор каждую среду', ctx)).toMatchObject({ recurrence: { kind: 'weekly', days: [3] }, due_date: '2026-12-02' })
    expect(parseQuick('аренда 30000 каждый месяц', ctx)).toMatchObject({ amount: 3000000, recurrence: { kind: 'monthly', day: 1 }, due_date: '2026-12-01' })
    expect(parseQuick('страховка каждый год', ctx)).toMatchObject({ recurrence: { kind: 'yearly' } })
  })

  it('/проект и /категория', () => {
    expect(parseQuick('купить плитку /ремонт', ctx)).toMatchObject({ kind: 'task', project_id: 'p1', title: 'Купить плитку' })
    expect(parseQuick('шаурма 300 /кафе', ctx)).toMatchObject({ kind: 'expense', category_id: cat('Кафе'), title: 'Шаурма' })
  })

  it('число в тексте задачи с датой — не сумма, если это время или дата', () => {
    const p = parseQuick('в 18 забрать ребёнка', ctx)
    expect(p).toMatchObject({ kind: 'task', due_time: '18:00', title: 'Забрать ребёнка' })
    expect(p.amount).toBeUndefined()
  })

  it('несколько строк или длинный текст — заметка', () => {
    expect(parseQuick('Идеи для отпуска\nгоры\nморе', ctx)).toMatchObject({ kind: 'note', title: 'Идеи для отпуска', body: 'горы\nморе' })
    const long = 'Сегодня понял, что утром работается лучше всего, если не открывать почту до обеда и сначала сделать одну большую задачу'
    expect(parseQuick(long, ctx).kind).toBe('note')
  })

  it('короткая фраза без суммы — задача во «Входящие»', () => {
    expect(parseQuick('купить молоко', ctx)).toMatchObject({ kind: 'task', title: 'Купить молоко', priority: 4 })
  })

  it('неизвестное слово с суммой — расход без категории', () => {
    const p = parseQuick('шаурма 300', ctx)
    expect(p).toMatchObject({ kind: 'expense', amount: 30000 })
    expect(p.category_id).toBeUndefined()
  })
})

describe('быстрый ввод: сумма без потолка (QA 2026-12-05, №3)', () => {
  it('число длиннее 12 цифр — не сумма', () => {
    const ctx = { today: '2026-12-05', mainCurrency: 'RUB', categories: [], projects: [], hints: [], now: Date.parse('2026-12-05T12:00:00+03:00') }
    expect(parseQuick('кофе 9999999999999999', ctx).amount).toBeUndefined()
    expect(parseQuick('кофе 350', ctx).amount).toBe(35000)
  })
})

describe('«каждый год» запоминает число (QA 2026-12-05, №13)', () => {
  it('день из даты', () => {
    const ctx = { today: '2028-02-29', mainCurrency: 'RUB', categories: [], projects: [], hints: [], now: Date.parse('2028-02-29T12:00:00+03:00') }
    expect(parseQuick('день рождения каждый год', ctx)).toMatchObject({ recurrence: { kind: 'yearly', day: 29 }, due_date: '2028-02-29' })
  })
})
