import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { crc32, zip } from '../export/zip'
import { parseCsv } from './csv'
import { parseDue } from './dates'
import { buildTxns, guessDateOrder, guessMapping, parseAmount, parseDateValue } from './money'
import { parseTodoistCsv, projectName, tagOf } from './todoist'
import { unzip } from './zipread'

const TODAY = '2026-12-03' // четверг

describe('CSV', () => {
  it('кавычки, "" внутри, перевод строки в ячейке, BOM, разделитель «;»', () => {
    expect(parseCsv('﻿a;b\r\n"x;1";"он сказал ""да""\nи ушёл"\r\n')).toEqual([
      ['a', 'b'],
      ['x;1', 'он сказал "да"\nи ушёл'],
    ])
    expect(parseCsv('a,b\n1,2\n\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

describe('ZIP', () => {
  it('без сжатия и со сжатием deflate, UTF-8 имена, служебные файлы пропущены', async () => {
    const stored = await unzip(zip([{ name: 'Входящие.csv', data: 'TYPE,CONTENT' }, { name: '__MACOSX/._x', data: 'x' }]))
    expect(stored.map((f) => [f.name, new TextDecoder().decode(f.data)])).toEqual([['Входящие.csv', 'TYPE,CONTENT']])

    // Архив со сжатием, как у Todoist: один файл, метод 8.
    const name = new TextEncoder().encode('Ремонт.csv')
    const data = new TextEncoder().encode('TYPE,CONTENT\ntask,Купить плитку\n'.repeat(20))
    const packed = deflateRawSync(data)
    const out = new Uint8Array(30 + name.length + packed.length + 46 + name.length + 22)
    const v = new DataView(out.buffer)
    v.setUint32(0, 0x04034b50, true)
    v.setUint16(6, 0x0800, true)
    v.setUint16(8, 8, true)
    v.setUint32(14, crc32(data), true)
    v.setUint32(18, packed.length, true)
    v.setUint32(22, data.length, true)
    v.setUint16(26, name.length, true)
    out.set(name, 30)
    out.set(packed, 30 + name.length)
    const c = 30 + name.length + packed.length
    v.setUint32(c, 0x02014b50, true)
    v.setUint16(c + 8, 0x0800, true)
    v.setUint16(c + 10, 8, true)
    v.setUint32(c + 16, crc32(data), true)
    v.setUint32(c + 20, packed.length, true)
    v.setUint32(c + 24, data.length, true)
    v.setUint16(c + 28, name.length, true)
    v.setUint32(c + 42, 0, true)
    out.set(name, c + 46)
    const e = c + 46 + name.length
    v.setUint32(e, 0x06054b50, true)
    v.setUint16(e + 8, 1, true)
    v.setUint16(e + 10, 1, true)
    v.setUint32(e + 12, 46 + name.length, true)
    v.setUint32(e + 16, c, true)
    const [f] = await unzip(out)
    expect(f.name).toBe('Ремонт.csv')
    expect(new TextDecoder().decode(f.data)).toBe(new TextDecoder().decode(data))
  })

  it('не ZIP — понятная ошибка', async () => {
    await expect(unzip(new TextEncoder().encode('просто текст, а не архив'))).rejects.toThrow('не ZIP')
  })
})

describe('сроки из Todoist', () => {
  it('английские фразы', () => {
    expect(parseDue('today', TODAY)).toEqual({ due_date: '2026-12-03' })
    expect(parseDue('tomorrow 10am', TODAY)).toEqual({ due_date: '2026-12-04', due_time: '10:00' })
    expect(parseDue('Dec 25', TODAY)).toEqual({ due_date: '2026-12-25' })
    expect(parseDue('25 Dec 2027 at 6:30 pm', TODAY)).toEqual({ due_date: '2027-12-25', due_time: '18:30' })
    expect(parseDue('January 5, 2027', TODAY)).toEqual({ due_date: '2027-01-05' })
    expect(parseDue('2027-02-01', TODAY)).toEqual({ due_date: '2027-02-01' })
    expect(parseDue('every day', TODAY)).toEqual({ due_date: TODAY, recurrence: { kind: 'daily' } })
    expect(parseDue('every monday, friday', TODAY)).toEqual({ due_date: '2026-12-04', recurrence: { kind: 'weekly', days: [1, 5] } })
    expect(parseDue('every weekday', TODAY)).toEqual({ due_date: TODAY, recurrence: { kind: 'weekly', days: [1, 2, 3, 4, 5] } })
    expect(parseDue('every 1st', TODAY)).toEqual({ due_date: '2027-01-01', recurrence: { kind: 'monthly', day: 1 } })
    expect(parseDue('every month', TODAY)).toEqual({ due_date: TODAY, recurrence: { kind: 'monthly', day: 3 } })
    expect(parseDue('every! 3 days', TODAY)).toEqual({ due_date: TODAY, recurrence: { kind: 'after', days: 3 } })
    expect(parseDue('every year', TODAY)).toEqual({ due_date: TODAY, recurrence: { kind: 'yearly' } })
  })

  it('русские — быстрым вводом, только если разобрано целиком', () => {
    expect(parseDue('каждый понедельник', TODAY)).toEqual({ due_date: '2026-12-07', recurrence: { kind: 'weekly', days: [1] } })
    expect(parseDue('25 дек 10:00', TODAY)).toEqual({ due_date: '2026-12-25', due_time: '10:00' })
    expect(parseDue('каждые 3 дня', TODAY)).toBeNull()
  })

  it('непонятное — null', () => {
    expect(parseDue('every 3rd friday', TODAY)).toBeNull()
    expect(parseDue('Feb 30', TODAY)).toBeNull()
    expect(parseDue('after work', TODAY)).toBeNull()
  })
})

describe('Todoist', () => {
  const csv = [
    'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG',
    'meta,view_style=list,,,,,,,,,,,,',
    'task,Купить плитку @ремонт @срочно,Белая 20×20,1,1,Аня (1),,tomorrow,en,Europe/Moscow,,None,,',
    'task,Затирка,,4,2,Аня (1),,,en,,,None,,',
    'task,Клей,,4,3,Аня (1),,,en,,,None,,',
    'note,Взять в Леруа,,,,Аня (1),,,,,,,,',
    'section,Кухня,,,,,,,,,,,,',
    'task,Позвонить мастеру,,2,1,Аня (1),,every 3rd friday,en,,,None,2026-12-20,en',
  ].join('\n')

  it('проект, приоритеты, подзадачи (глубже — к верхней), метки и раздел — теги, комментарии и непонятный срок — в описание', () => {
    const p = parseTodoistCsv(csv, 'backup/Ремонт [2203306141].csv', TODAY)
    expect(p.name).toBe('Ремонт')
    expect(p.inbox).toBe(false)
    expect(p.unparsedDates).toBe(1)
    expect(p.tasks.map((t) => [t.title, t.priority, t.parent, t.tags])).toEqual([
      ['Купить плитку', 1, undefined, ['ремонт', 'срочно']],
      ['Затирка', 4, 0, []],
      ['Клей', 4, 0, []],
      ['Позвонить мастеру', 2, undefined, ['кухня']],
    ])
    expect(p.tasks[0].due).toEqual({ due_date: '2026-12-04' })
    expect(p.tasks[0].note_md).toBe('Белая 20×20')
    expect(p.tasks[2].note_md).toBe('**Комментарии:**\n\n- Взять в Леруа')
    expect(p.tasks[3].due).toBeUndefined()
    expect(p.tasks[3].note_md).toBe('Срок в Todoist: every 3rd friday\n\nДедлайн в Todoist: 2026-12-20')
  })

  it('«Inbox» и «Входящие» — во «Входящие»; не Todoist — ошибка', () => {
    expect(parseTodoistCsv('TYPE,CONTENT\ntask,x', 'Inbox.csv', TODAY).inbox).toBe(true)
    expect(parseTodoistCsv('TYPE,CONTENT\ntask,x', 'Входящие.csv', TODAY).inbox).toBe(true)
    expect(() => parseTodoistCsv('date,amount\n1,2', 'money.csv', TODAY)).toThrow('не выгрузка Todoist')
    expect(projectName('Личное.CSV')).toBe('Личное')
    expect(tagOf('Мой раздел / дом')).toBe('мой-раздел-дом')
  })
})

describe('операции из CSV', () => {
  it('Monefy: столбцы угадываются, «amount», а не «converted amount»', () => {
    const header = ['date', 'account', 'category', 'amount', 'currency', 'converted amount', 'currency', 'description']
    expect(guessMapping(header)).toEqual({ date: 0, account: 1, category: 2, amount: 3, currency: 4, comment: 7 })
    expect(guessMapping(['Дата операции', 'Сумма операции', 'Категория', 'Описание'])).toEqual({ date: 0, amount: 1, category: 2, comment: 3 })
  })

  it('суммы в разных записях', () => {
    expect(parseAmount('1 234,56')).toBe(1234.56)
    expect(parseAmount('-1,234.56')).toBe(-1234.56)
    expect(parseAmount('1.234,5')).toBe(1234.5)
    expect(parseAmount('1,234')).toBe(1234)
    expect(parseAmount('−250 ₽')).toBe(-250)
    expect(parseAmount('(500)')).toBe(-500)
    expect(parseAmount('1.234.567')).toBe(1234567)
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('1-2')).toBeNull()
  })

  it('даты: порядок по самим датам', () => {
    expect(guessDateOrder(['03/12/2026', '25/12/2026'])).toBe('dmy')
    expect(guessDateOrder(['12/03/2026', '12/25/2026'])).toBe('mdy')
    expect(guessDateOrder(['2026-12-03 10:00'])).toBe('ymd')
    expect(guessDateOrder(['01.02.2026'])).toBe('dmy') // неясно — как принято у нас
    expect(parseDateValue('03.12.26', 'dmy')).toBe('2026-12-03')
    expect(parseDateValue('12/25/2026 18:00', 'mdy')).toBe('2026-12-25')
    expect(parseDateValue('31.02.2026', 'dmy')).toBeNull()
  })

  it('знак — вид, «тип» важнее знака, «все — расходы», ошибки по строкам, ключи повторов', () => {
    const rows = [
      ['03.12.2026', 'Карта', 'Кафе', '-350,50', 'RUB', 'кофе'],
      ['03.12.2026', 'Карта', 'Зарплата', '100000', 'RUB', ''],
      ['вчера', 'Карта', 'Кафе', '-1', 'RUB', ''],
      ['03.12.2026', '', 'Кафе', '12.5', 'USD', ''],
      ['03.12.2026', 'Карта', 'Кафе', '-350,50', 'RUB', 'кофе'],
    ]
    const map = { date: 0, account: 1, category: 2, amount: 3, currency: 4, comment: 5 }
    const { txns, problems } = buildTxns(rows, map, { dateOrder: 'dmy', allExpenses: false, defaultCurrency: 'RUB', defaultAccount: 'Импорт' })
    expect(problems).toEqual([{ line: 4, reason: 'дата «вчера» не разобралась' }])
    expect(txns.map((t) => [t.kind, t.amount, t.currency, t.account, t.category])).toEqual([
      ['expense', 35050, 'RUB', 'Карта', 'Кафе'],
      ['income', 10000000, 'RUB', 'Карта', 'Зарплата'],
      ['income', 1250, 'USD', 'Импорт', 'Кафе'],
      ['expense', 35050, 'RUB', 'Карта', 'Кафе'],
    ])
    // Две одинаковые строки — разные операции (кофе дважды), но при повторном импорте те же ключи.
    expect(txns[0].key).not.toBe(txns[3].key)
    expect(buildTxns(rows, map, { dateOrder: 'dmy', allExpenses: false, defaultCurrency: 'RUB', defaultAccount: 'Импорт' }).txns.map((t) => t.key)).toEqual(txns.map((t) => t.key))
    const all = buildTxns(rows, map, { dateOrder: 'dmy', allExpenses: true, defaultCurrency: 'RUB', defaultAccount: 'Импорт' }).txns
    expect(all.every((t) => t.kind === 'expense')).toBe(true)
    const typed = buildTxns([['03.12.2026', 'Доход', '500']], { date: 0, kind: 1, amount: 2 }, { dateOrder: 'dmy', allExpenses: false, defaultCurrency: 'RUB', defaultAccount: 'Импорт' }).txns
    expect(typed[0].kind).toBe('income')
  })
})

describe('ZIP-бомба (QA 2026-12-05, №16)', () => {
  function deflated(nameStr: string, data: Uint8Array): Uint8Array {
    const name = new TextEncoder().encode(nameStr)
    const packed = deflateRawSync(data)
    const out = new Uint8Array(30 + name.length + packed.length + 46 + name.length + 22)
    const v = new DataView(out.buffer)
    v.setUint32(0, 0x04034b50, true)
    v.setUint16(8, 8, true)
    v.setUint32(18, packed.length, true)
    v.setUint16(26, name.length, true)
    out.set(name, 30)
    out.set(packed, 30 + name.length)
    const c = 30 + name.length + packed.length
    v.setUint32(c, 0x02014b50, true)
    v.setUint16(c + 10, 8, true)
    v.setUint32(c + 20, packed.length, true)
    v.setUint32(c + 24, 1, true) // заголовок врёт о размере — проверяем по факту
    v.setUint16(c + 28, name.length, true)
    out.set(name, c + 46)
    const e = c + 46 + name.length
    v.setUint32(e, 0x06054b50, true)
    v.setUint16(e + 8, 1, true)
    v.setUint16(e + 10, 1, true)
    v.setUint32(e + 12, 46 + name.length, true)
    v.setUint32(e + 16, c, true)
    return out
  }
  it('сжатое раздувается сверх предела — понятная ошибка, а не зависание', async () => {
    const bomb = deflated('a.csv', new Uint8Array(20 * 1024 * 1024))
    expect(bomb.length).toBeLessThan(100_000)
    await expect(unzip(bomb, 1024 * 1024)).rejects.toThrow('слишком большой')
  })
  it('несжатое сверх предела — тоже', async () => {
    await expect(unzip(zip([{ name: 'a.csv', data: 'x'.repeat(3000) }]), 2000)).rejects.toThrow('слишком большой')
    expect((await unzip(zip([{ name: 'a.csv', data: 'x'.repeat(3000) }]), 4000)).length).toBe(1)
  })
})
