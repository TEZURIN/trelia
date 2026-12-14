// Что внутри архива экспорта: заметки — Markdown по папкам блокнотов (открываются в Obsidian), задачи — список
// Markdown, операции — CSV для Excel (точка с запятой, запятая в дробях, BOM).
import { describe, expect, it } from 'vitest'

import type { Notebook } from '../notes/model'
import type { Task, Project } from '../tasks/lists'
import type { Account, Category, Txn } from '../money/stats'
import { notePaths, receiptPaths, safeName, tasksMarkdown, txnsCsv } from './build'

describe('экспорт', () => {
  it('имя файла без запрещённых знаков', () => {
    expect(safeName('План: кухня/ванная?')).toBe('План- кухня-ванная-')
    expect(safeName('  ..  ')).toBe('Без названия')
  })

  it('заметки — по папкам блокнотов, одинаковые названия не перезаписывают друг друга', () => {
    const books: Notebook[] = [
      { id: 'w', name: 'Работа', order: 0 },
      { id: 'p', name: 'Проекты', parent_id: 'w', order: 0 },
    ]
    expect(
      notePaths(
        [
          { id: '1', title: 'План', notebook_id: 'p' },
          { id: '2', title: 'План', notebook_id: 'p' },
          { id: '3', title: '', notebook_id: null },
          { id: '4', title: 'Лишний', notebook_id: 'удалён' },
        ],
        books,
      ),
    ).toEqual(
      new Map([
        ['1', 'Заметки/Работа/Проекты/План.md'],
        ['2', 'Заметки/Работа/Проекты/План (2).md'],
        ['3', 'Заметки/Без названия.md'],
        ['4', 'Заметки/Лишний.md'],
      ]),
    )
  })

  it('операции — CSV для Excel', () => {
    const accounts = [{ id: 'a', name: 'Карта', currency: 'RUB', initial: 0 }, { id: 'b', name: 'Наличные', currency: 'RUB', initial: 0 }] as Account[]
    const cats = [{ id: 'c', name: 'Кафе', kind: 'expense', icon: '', color: '', order: 0 }] as Category[]
    const txns = [
      { id: '2', kind: 'expense', amount: 35050, currency: 'RUB', account_id: 'a', category_id: 'c', date: '2026-12-02', comment: 'кофе; "латте"', tags: ['утро'] },
      { id: '1', kind: 'transfer', amount: 100000, currency: 'RUB', account_id: 'a', to_account_id: 'b', to_amount: 100000, date: '2026-12-01' },
    ] as Txn[]
    const receipts = receiptPaths(
      [
        { id: 'r1', name: 'Чек.jpg', txn_id: '2' },
        { id: 'r2', name: 'Чек 2.JPG', txn_id: '2' },
        { id: 'r3', name: 'чужой.jpg', txn_id: 'нет такой' },
      ],
      txns,
    )
    expect([...receipts.values()]).toEqual(['Чеки/2026-12-02 350,50 ₽.jpg', 'Чеки/2026-12-02 350,50 ₽ (2).jpg'])
    expect(txnsCsv(txns, accounts, cats, new Map([['2', [...receipts.values()]]])).split('\r\n')).toEqual([
      '﻿Дата;Вид;Сумма;Валюта;Счёт;Категория;Комментарий;Теги;На счёт;Зачислено;Чек',
      '2026-12-01;Перевод;1000,00;RUB;Карта;;;;Наличные;1000,00;',
      '2026-12-02;Расход;350,50;RUB;Карта;Кафе;"кофе; ""латте""";утро;;;Чеки/2026-12-02 350,50 ₽.jpg, Чеки/2026-12-02 350,50 ₽ (2).jpg',
      '',
    ])
  })

  it('задачи — списком Markdown по проектам, подзадачи с отступом, выполненные — с отметкой', () => {
    const projects: Project[] = [{ id: 'r', name: 'Ремонт', color: 'blue', order: 0 }]
    const tasks = [
      { id: '1', title: 'Купить плитку', priority: 1, project_id: 'r', due_date: '2026-12-03', tags: ['ремонт'] },
      { id: '2', title: 'Белая', priority: 4, parent_id: '1' },
      { id: '3', title: 'Аренда', priority: 4, due_date: '2027-01-05', recurrence: { kind: 'monthly', day: 5 }, amount: 3500000, currency: 'RUB' },
      { id: '4', title: 'Замер', priority: 4, project_id: 'r', done_at: '2026-12-01T10:00:00Z' },
    ] as Task[]
    expect(tasksMarkdown(tasks, projects)).toBe(
      [
        '# Задачи',
        '',
        '## Входящие',
        '',
        '- [ ] Аренда 📅 2027-01-05 🔁 5 числа · 35 000 ₽',
        '',
        '## Ремонт',
        '',
        '- [ ] Купить плитку ⏫ 📅 2026-12-03 #ремонт',
        '  - [ ] Белая',
        '- [x] Замер ✅ 2026-12-01',
        '',
      ].join('\n'),
    )
  })
})

describe('экспорт: формулы и даты (QA 2026-12-05, №14–15)', () => {
  const acc: Account[] = [{ id: 'a', name: '=Счёт', currency: 'RUB', initial: 0 } as Account]
  it('текст с = + - @ в начале — с апострофом, суммы — как есть', () => {
    const txns = [{ id: '1', kind: 'expense', amount: 150000, currency: 'RUB', account_id: 'a', date: '2026-12-01', comment: '=HYPERLINK("http://x";"y")', tags: [] } as unknown as Txn]
    const csv = txnsCsv(txns, acc, [])
    expect(csv).toContain(`"'=HYPERLINK(""http://x"";""y"")"`)
    expect(csv).toContain(";'=Счёт;")
    expect(csv).toContain(';1500,00;')
    for (const s of ['+7 999', '-минус', '@all']) expect(txnsCsv([{ ...txns[0], comment: s }], acc, [])).toContain(`;'${s};`)
  })
  it('дата выполнения — по местному времени (тесты идут в Europe/Moscow)', () => {
    const md = tasksMarkdown([{ id: 't', title: 'Ночью', priority: 4, done_at: '2026-12-04T22:30:00.000Z' } as Task], [])
    expect(md).toContain('✅ 2026-12-05')
  })
})
