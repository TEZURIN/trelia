// Содержимое архива экспорта (SPEC.md 5.x). Заметки — Markdown как в Obsidian: папки = блокноты, [[ссылки]] по
// названию, вложения — в «Заметки/Вложения» (Obsidian находит ![[имя]] в любой папке). Задачи — список Markdown
// (формат плагина Tasks: 📅 срок, ⏫ приоритет, ✅ выполнено). Операции — CSV для Excel, фото чеков — в «Чеки».
// Всё целиком — data.json.
import { currencyDigits, formatMoney } from '../money/currency'
import { type Account, type Category, type Txn, todayIso } from '../money/stats'
import type { Notebook } from '../notes/model'
import { bookPath } from '../notes/notebooks'
import type { Project, Task } from '../tasks/lists'
import { describeRecurrence } from '../tasks/recur'

const plainSpaces = (s: string) => s.replace(/[  ]/g, ' ')

export function safeName(s: string): string {
  const out = s
    // eslint-disable-next-line no-control-regex -- управляющие символы в имени файла недопустимы
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120)
  return out || 'Без названия'
}

/** Уникальное имя в папке: «План», «План (2)», … */
function unique(path: string, ext: string, taken: Set<string>): string {
  let p = `${path}${ext}`
  for (let i = 2; taken.has(p.toLowerCase()); i++) p = `${path} (${i})${ext}`
  taken.add(p.toLowerCase())
  return p
}

export function notePaths(notes: { id: string; title?: string; notebook_id?: string | null }[], notebooks: Notebook[]): Map<string, string> {
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const n of notes) {
    const dirs = n.notebook_id ? bookPath(notebooks, n.notebook_id).map((b) => safeName(b.name)) : []
    out.set(n.id, unique(['Заметки', ...dirs, safeName(n.title ?? '')].join('/'), '.md', taken))
  }
  return out
}

/** Фото чеков в «Чеки»: «2026-12-02 1 234,56 ₽.jpg», несколько на дату — с номером. */
export function receiptPaths(atts: { id: string; name: string; txn_id?: string }[], txns: Txn[]): Map<string, string> {
  const byId = new Map(txns.map((t) => [t.id, t]))
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const a of atts) {
    const t = a.txn_id ? byId.get(a.txn_id) : undefined
    if (!t) continue
    const dot = a.name.lastIndexOf('.')
    const ext = dot > 0 ? a.name.slice(dot).toLowerCase() : ''
    out.set(a.id, unique(`Чеки/${safeName(`${t.date} ${plainSpaces(formatMoney(t.amount, t.currency))}`)}`, ext, taken))
  }
  return out
}

/** Имена вложений в «Заметки/Вложения»: совпавшие по имени получают номер. */
export function attachmentPaths(atts: { id: string; name: string }[]): Map<string, string> {
  const taken = new Set<string>()
  const out = new Map<string, string>()
  for (const a of atts) {
    const name = safeName(a.name)
    const dot = name.lastIndexOf('.')
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
    out.set(a.id, unique(`Заметки/Вложения/${base}`, ext, taken))
  }
  return out
}

const decimal = (minor: number, cur: string) => {
  const d = currencyDigits(cur)
  const neg = minor < 0
  const s = String(Math.abs(minor)).padStart(d + 1, '0')
  return `${neg ? '-' : ''}${d ? `${s.slice(0, -d)},${s.slice(-d)}` : s}`
}
// Текст, который начинается с = + - @, Excel выполнит как формулу («=HYPERLINK(…)» из чужой выписки) —
// впереди апостроф, его Excel не показывает (QA 2026-12-05, №14). Числа («-1500,00») не трогаем.
const NUMBER = /^-?\d+(,\d+)?$/
const cell = (raw: string) => {
  const v = /^[=+\-@\t\r]/.test(raw) && !NUMBER.test(raw) ? `'${raw}` : raw
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}
const KIND: Record<string, string> = { expense: 'Расход', income: 'Доход', transfer: 'Перевод' }

/** receipts: id операции → пути её чеков в архиве. */
export function txnsCsv(txns: Txn[], accounts: Account[], categories: Category[], receipts: Map<string, string[]> = new Map()): string {
  const acc = new Map(accounts.map((a) => [a.id, a]))
  const cat = new Map(categories.map((c) => [c.id, c.name]))
  const rows = [['Дата', 'Вид', 'Сумма', 'Валюта', 'Счёт', 'Категория', 'Комментарий', 'Теги', 'На счёт', 'Зачислено', 'Чек']]
  for (const t of [...txns].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    const to = t.to_account_id ? acc.get(t.to_account_id) : undefined
    rows.push([
      t.date,
      KIND[t.kind] ?? t.kind,
      decimal(t.amount, t.currency),
      t.currency,
      acc.get(t.account_id)?.name ?? '',
      t.category_id ? (cat.get(t.category_id) ?? '') : '',
      t.comment ?? '',
      (t.tags ?? []).join(' '),
      to?.name ?? '',
      t.kind === 'transfer' && to ? decimal(t.to_amount ?? t.amount, to.currency) : '',
      (receipts.get(t.id) ?? []).join(', '),
    ])
  }
  return `﻿${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`
}

const PRIORITY: Record<number, string> = { 1: ' ⏫', 2: ' 🔼', 3: ' 🔽' }

function taskLine(t: Task, indent: string): string {
  const parts = [`${indent}- [${t.done_at ? 'x' : ' '}] ${t.title}${PRIORITY[t.priority] ?? ''}`]
  if (t.due_date) parts.push(`📅 ${t.due_date}${t.due_time ? ` ${t.due_time}` : ''}`)
  if (t.recurrence) parts.push(`🔁 ${describeRecurrence(t.recurrence)}`)
  // День выполнения — по часам устройства, а не UTC: выполненное в 01:00 по Москве — сегодня (QA 2026-12-05, №15).
  if (t.done_at) parts.push(`✅ ${todayIso(new Date(t.done_at))}`)
  let line = parts.join(' ')
  if (t.amount) line += ` · ${t.pay_kind === 'income' ? '+' : ''}${plainSpaces(formatMoney(t.amount, t.currency ?? 'RUB'))}`
  if (t.tags?.length) line += ` ${t.tags.map((g) => `#${g}`).join(' ')}`
  return line
}

export function tasksMarkdown(tasks: Task[], projects: Project[]): string {
  const top = tasks.filter((t) => !t.parent_id || !tasks.some((p) => p.id === t.parent_id))
  const kids = (id: string) => tasks.filter((t) => t.parent_id === id).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  const order = (a: Task, b: Task) => Number(!!a.done_at) - Number(!!b.done_at) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || (a.order ?? 0) - (b.order ?? 0)
  const groups: [string, Task[]][] = [['Входящие', top.filter((t) => !t.project_id || !projects.some((p) => p.id === t.project_id))]]
  for (const p of [...projects].sort((a, b) => a.order - b.order)) groups.push([p.name, top.filter((t) => t.project_id === p.id)])
  const out = ['# Задачи', '']
  for (const [name, list] of groups) {
    if (!list.length) continue
    out.push(`## ${name}`, '')
    for (const t of [...list].sort(order)) {
      out.push(taskLine(t, ''))
      for (const k of kids(t.id)) out.push(taskLine(k, '  '))
    }
    out.push('')
  }
  return out.join('\n')
}
