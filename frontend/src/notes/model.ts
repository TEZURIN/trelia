// Заметки и блокноты: создание, ежедневная заметка, переименование со ссылками.
import { db } from '../db'
import { newId, save } from '../store'
import { setItemDone } from './checklist'
import { extractLinks, extractTags, renameLinks, titleKey } from './links'
import { type NoteVersion, addVersion, snapshotBeforeSave } from './versions'
import { editText, newState, textOf } from './ydoc'

export type Note = {
  id: string
  title: string
  notebook_id?: string | null
  /** Документ Yjs (base64) — источник истины для текста. */
  body_y?: string
  /** Markdown, производное от body_y: для списков, поиска, ссылок. */
  text?: string
  tags?: string[]
  /** Ежедневная заметка — на эту дату. */
  daily_date?: string
  pinned?: boolean
}
export type Notebook = { id: string; name: string; parent_id?: string | null; order: number }

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
export const dailyTitle = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`

/** id ежедневной заметки выводится из даты: два устройства создадут одну и ту же заметку, и она сольётся. */
export const dailyId = (date: string) => `da000000-0000-7000-8000-0000${date.replace(/-/g, '')}`

export async function ensureDaily(date: string): Promise<string> {
  const id = dailyId(date)
  const cur = await db.objects.get(id)
  if (!cur || cur.data.deleted) await save('note', id, { title: dailyTitle(date), daily_date: date, body_y: newState(''), text: '', tags: [], deleted: false })
  return id
}

export async function createNote(fields: { id?: string; title?: string; notebook_id?: string | null; text?: string } = {}): Promise<string> {
  const id = fields.id ?? newId()
  const text = fields.text ?? ''
  await save('note', id, { title: fields.title ?? '', notebook_id: fields.notebook_id ?? null, body_y: newState(text), text, tags: extractTags(text) })
  return id
}

/** Сохранить новое состояние текста (из редактора). */
export async function saveBody(id: string, state: string): Promise<void> {
  // Перед новым сеансом правки — версия со старого текста (notes/versions.ts).
  await snapshotBeforeSave(id)
  const text = textOf(state)
  await save('note', id, { body_y: state, text, tags: extractTags(text) })
}

/**
 * Переименовать заметку и переписать ссылки на неё в других заметках. Правка текста — точечная
 * (удалить и вставить только изменённые места), чтобы не затирать чужие одновременные правки.
 */
export async function renameNote(id: string, from: string, to: string): Promise<number> {
  await save('note', id, { title: to })
  if (!from.trim() || titleKey(from) === titleKey(to)) return 0
  const notes = (await db.objects.where('type').equals('note').toArray()).filter((o) => !o.data.deleted && o.id !== id)
  let changed = 0
  for (const o of notes) {
    const text = (o.data.text as string | undefined) ?? ''
    if (!extractLinks(text).some((l) => titleKey(l) === titleKey(from))) continue
    await saveBody(o.id, replaceText((o.data.body_y as string) ?? newState(text), renameLinks(text, from, to)))
    changed++
  }
  return changed
}

/** Заменить текст документа на next минимальной правкой: общий префикс и суффикс не трогаются. */
function replaceText(state: string, next: string): string {
  return editText(state, (t) => {
    const cur = t.toString()
    let a = 0
    while (a < cur.length && a < next.length && cur[a] === next[a]) a++
    let b = 0
    while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++
    t.delete(a, cur.length - a - b)
    t.insert(a, next.slice(a, next.length - b))
  })
}

/**
 * Задача из чек-листа выполнена (или возвращена) — отметить (снять) пункты «- [ ] [[Задача]]» во всех заметках.
 * Возвращает, сколько заметок изменилось.
 */
export async function syncChecklist(taskTitle: string, done: boolean): Promise<number> {
  if (!taskTitle.trim()) return 0
  const notes = (await db.objects.where('type').equals('note').toArray()).filter((o) => !o.data.deleted)
  let changed = 0
  for (const o of notes) {
    const text = (o.data.text as string | undefined) ?? ''
    if (!text.includes('[[')) continue
    const next = setItemDone(text, taskTitle, done)
    if (next === null) continue
    await saveBody(o.id, replaceText((o.data.body_y as string) ?? newState(text), next))
    changed++
  }
  return changed
}

/**
 * Вернуть текст версии. Текущий текст сначала сохраняется версией — восстановление тоже можно откатить.
 * Правка точечная, как при переименовании: одновременные правки с других устройств не затираются.
 */
export async function restoreVersion(noteId: string, v: NoteVersion): Promise<void> {
  const row = await db.objects.get(noteId)
  if (!row) return
  const cur = (row.data.text as string | undefined) ?? ''
  if (cur === v.text) return
  if (cur.trim()) await addVersion(noteId, (row.data.title as string) ?? '', cur, Date.now())
  const state = replaceText((row.data.body_y as string) ?? newState(cur), v.text)
  await save('note', noteId, { body_y: state, text: v.text, tags: extractTags(v.text) })
}

