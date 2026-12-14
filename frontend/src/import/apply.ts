// Запись разобранного импорта в базу. Проекты, блокноты, категории и счета ищутся по названию (без учёта
// регистра) и создаются, если их нет. У каждого созданного объекта — import_key (повторный импорт того же
// файла пропускает уже перенесённое) и import_batch (по нему «Отменить импорт» убирает всё созданное:
// задачи, заметки и операции — в корзину, новые проекты, блокноты, категории и счета — удаляются).
import { addAttachment } from '../attachments/model'
import { db } from '../db'
import { createNote } from '../notes/model'
import { SETTINGS_ID, SLOTS } from '../money/palette'
import type { CategoryKind } from '../money/stats'
import { newId, removeMany, save, saveMany } from '../store'
import { fingerprint } from './csv'
import type { ImportNote } from './enex'
import type { ImportTxn } from './money'
import type { ImportProject } from './todoist'

export type ImportPlan =
  | { source: 'todoist'; projects: ImportProject[] }
  | { source: 'evernote'; notebooks: { name: string; notes: ImportNote[] }[] }
  | { source: 'money'; txns: ImportTxn[] }

export type ImportResult = { batch: string; created: number; skipped: number; containers: string[] }
type Progress = (done: number, total: number) => void

const key = (s: string) => s.trim().toLowerCase()
const CHUNK = 250

type Live = { id: string; data: Record<string, unknown> }
/** Живые личные объекты: импорт пишет в личное, общие счета, категории и проекты групп не трогает. */
async function live(type: string): Promise<Live[]> {
  return (await db.objects.where('type').equals(type).toArray()).filter((o) => !o.data.deleted && !o.space)
}

async function existingKeys(type: string): Promise<Set<string>> {
  return new Set((await live(type)).map((o) => o.data.import_key as string | undefined).filter((k): k is string => !!k))
}

/** Ключи задач: проект + верхняя задача + название + номер повтора (две одинаковые задачи — обе переносятся). */
export function taskKeys(p: ImportProject): string[] {
  const seen = new Map<string, number>()
  return p.tasks.map((t) => {
    const base = [p.name, t.parent !== undefined ? p.tasks[t.parent].title : '', t.title].join('\u0001')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return `todoist:${fingerprint(base)}:${n}`
  })
}

export function noteKeys(notebook: string, notes: ImportNote[]): string[] {
  const seen = new Map<string, number>()
  return notes.map((x) => {
    const base = [notebook, x.title, x.created ?? '', x.text.length].join('\u0001')
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return `enex:${fingerprint(base)}:${n}`
  })
}

/** Найти по названию или создать; созданное — помечено партией. */
function finder(type: string, rows: Live[], batch: string, created: string[], extra: (name: string, order: number) => Record<string, unknown>, match: (o: Live) => boolean = () => true) {
  const byName = new Map(rows.filter(match).map((o) => [key(String(o.data.name ?? '')), o.id]))
  let order = rows.length
  return async (name: string): Promise<string> => {
    const k = key(name)
    const found = byName.get(k)
    if (found) return found
    const id = newId()
    await save(type, id, { name: name.trim(), ...extra(name, order++), import_batch: batch })
    byName.set(k, id)
    created.push(`${type}:${name.trim()}`)
    return id
  }
}

async function applyTodoist(projects: ImportProject[], batch: string, progress: Progress): Promise<ImportResult> {
  const keyed = new Map((await live('task')).filter((o) => o.data.import_key).map((o) => [o.data.import_key as string, o.id]))
  const containers: string[] = []
  const projectRows = await live('project')
  const project = finder('project', projectRows, batch, containers, (_, order) => ({ color: SLOTS[order % SLOTS.length], order }))
  const total = projects.reduce((n, p) => n + p.tasks.length, 0)
  let done = 0
  let created = 0
  let skipped = 0
  let pack: Parameters<typeof saveMany>[0] = []
  const flush = async () => {
    await saveMany(pack)
    pack = []
    progress(done, total)
  }
  for (const p of projects) {
    const tkeys = taskKeys(p)
    if (tkeys.every((k) => keyed.has(k))) {
      skipped += tkeys.length
      done += tkeys.length
      progress(done, total)
      continue
    }
    const projectId = p.inbox ? undefined : await project(p.name)
    // id задач по порядку: уже перенесённая верхняя задача — её прежний id, подзадачи привяжутся к ней.
    const ids: string[] = []
    for (const [i, t] of p.tasks.entries()) {
      const prev = keyed.get(tkeys[i])
      if (prev) {
        skipped++
        ids.push(prev)
      } else {
        const id = newId()
        ids.push(id)
        const parent = t.parent !== undefined ? ids[t.parent] : undefined
        pack.push({ type: 'task', id, patch: {
          title: t.title,
          note_md: t.note_md,
          priority: t.priority,
          project_id: projectId ?? null,
          ...(parent ? { parent_id: parent } : {}),
          tags: t.tags,
          due_date: t.due?.due_date ?? null,
          due_time: t.due?.due_time ?? null,
          recurrence: t.due?.recurrence ?? null,
          end: t.due?.recurrence ? { mode: 'never' } : null,
          paid: 0,
          order: i,
          import_key: tkeys[i],
          import_batch: batch,
        } })
        created++
      }
      done++
      if (pack.length >= CHUNK) await flush()
    }
  }
  await flush()
  return { batch, created, skipped, containers }
}

async function applyEvernote(notebooks: { name: string; notes: ImportNote[] }[], batch: string, progress: Progress): Promise<ImportResult> {
  const keys = await existingKeys('note')
  const containers: string[] = []
  const notebook = finder('notebook', await live('notebook'), batch, containers, (_, order) => ({ parent_id: null, order }), (o) => !o.data.parent_id)
  const total = notebooks.reduce((n, b) => n + b.notes.length, 0)
  let done = 0
  let created = 0
  let skipped = 0
  for (const b of notebooks) {
    const nkeys = noteKeys(b.name, b.notes)
    const fresh = b.notes.map((n, i) => ({ n, k: nkeys[i] })).filter(({ k }) => !keys.has(k))
    skipped += b.notes.length - fresh.length
    done += b.notes.length - fresh.length
    if (!fresh.length) continue
    const notebookId = await notebook(b.name)
    for (const { n, k } of fresh) {
      const id = newId()
      await createNote({ id, title: n.title, notebook_id: notebookId, text: n.text })
      await save('note', id, { import_key: k, import_batch: batch })
      for (const r of n.resources) await addAttachment({ note_id: id }, { data: r.data, mime: r.mime, name: r.name, w: r.w, h: r.h })
      created++
      progress(++done, total)
    }
  }
  progress(total, total)
  return { batch, created, skipped, containers }
}

async function applyMoney(txns: ImportTxn[], batch: string, progress: Progress): Promise<ImportResult> {
  const keys = await existingKeys('txn')
  const containers: string[] = []
  const fresh = txns.filter((t) => !keys.has(t.key))

  const cats = await live('category')
  const category = (kind: CategoryKind) =>
    finder('category', cats, batch, containers, (_, order) => ({ kind, icon: 'ellipsis', color: SLOTS[order % SLOTS.length], order }), (o) => o.data.kind === kind)
  const byKind = { expense: category('expense'), income: category('income') }

  // Счёт ищется по названию; если такой есть, но в другой валюте — отдельный «Название (USD)».
  const accRows = await live('account')
  const accounts = new Map(accRows.map((o) => [key(String(o.data.name ?? '')), { id: o.id, currency: String(o.data.currency) }]))
  let accOrder = accRows.length
  const account = async (name: string, currency: string): Promise<string> => {
    const plain = accounts.get(key(name))
    if (plain?.currency === currency) return plain.id
    const label = plain ? `${name.trim()} (${currency})` : name.trim()
    const found = accounts.get(key(label))
    if (found) return found.id
    const id = newId()
    await save('account', id, { name: label, currency, initial: 0, kind: 'other', order: accOrder++, import_batch: batch })
    accounts.set(key(label), { id, currency })
    containers.push(`account:${label}`)
    return id
  }

  // Новые валюты — в список валют пользователя.
  const settings = (await db.objects.get(SETTINGS_ID))?.data as { currencies?: string[] } | undefined
  const have = settings?.currencies ?? []
  const add = [...new Set(fresh.map((t) => t.currency))].filter((c) => !have.includes(c))
  if (settings && add.length) await save('settings', SETTINGS_ID, { currencies: [...have, ...add] })

  // Пачками по CHUNK в одной транзакции: экраны и очередь пересчитываются раз на пачку (QA 2026-12-05, №8).
  let done = 0
  let pack: Parameters<typeof saveMany>[0] = []
  for (const t of fresh) {
    const id = newId()
    pack.push({ type: 'txn', id, patch: {
      kind: t.kind,
      amount: t.amount,
      currency: t.currency,
      account_id: await account(t.account, t.currency),
      category_id: await byKind[t.kind](t.category || 'Другое'),
      date: t.date,
      comment: t.comment,
      tags: [],
      rate: null,
      rate_to: null,
      import_key: t.key,
      import_batch: batch,
    } })
    if (pack.length >= CHUNK) {
      await saveMany(pack)
      done += pack.length
      pack = []
      progress(done, fresh.length)
    }
  }
  await saveMany(pack)
  progress(fresh.length, fresh.length)
  return { batch, created: fresh.length, skipped: txns.length - fresh.length, containers }
}

export async function applyImport(plan: ImportPlan, progress: Progress = () => {}): Promise<ImportResult> {
  const batch = newId()
  if (plan.source === 'todoist') return applyTodoist(plan.projects, batch, progress)
  if (plan.source === 'evernote') return applyEvernote(plan.notebooks, batch, progress)
  return applyMoney(plan.txns, batch, progress)
}

/** Отменить импорт: всё, что создано этой партией, — удалить (задачи, заметки, операции — в корзину). */
export async function undoImport(batch: string): Promise<number> {
  const rows = (await db.objects.toArray()).filter((o) => o.data.import_batch === batch && !o.data.deleted)
  // Сначала содержимое, потом контейнеры.
  const order = ['txn', 'task', 'note', 'project', 'notebook', 'category', 'account']
  rows.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
  for (let i = 0; i < rows.length; i += CHUNK * 4) await removeMany(rows.slice(i, i + CHUNK * 4).map((o) => o.id))
  return rows.filter((o) => ['txn', 'task', 'note'].includes(o.type)).length
}
