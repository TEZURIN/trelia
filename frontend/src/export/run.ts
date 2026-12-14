// Собрать архив экспорта из локальной базы: заметки и вложения (расшифрованные), задачи, операции, data.json.
// Вложения, которых ещё нет на устройстве, скачиваются; не удалось (нет связи) — в README список пропущенных.
import { loadFile } from '../attachments/transfer'
import type { Attachment } from '../attachments/model'
import { brand } from '../brand'
import { db } from '../db'
import type { Account, Category, Txn } from '../money/stats'
import { todayIso } from '../money/stats'
import type { Note, Notebook } from '../notes/model'
import type { Project, Task } from '../tasks/lists'
import { attachmentPaths, notePaths, receiptPaths, safeName, tasksMarkdown, txnsCsv } from './build'
import { type ZipEntry, zip } from './zip'

export type ExportResult = { file: File; counts: { notes: number; tasks: number; txns: number; files: number }; missing: string[] }

// В data.json не нужны: состояние Yjs (текст есть в text), ключи файлов (файлы лежат расшифрованными), служебное.
const SKIP_TYPES = new Set(['note_version', 'space_key'])
const SKIP_FIELDS = new Set(['body_y', 'key'])

export async function buildExport(onProgress?: (done: number, total: number) => void): Promise<ExportResult> {
  const rows = (await db.objects.toArray()).filter((o) => !o.data.deleted)
  const of = <T>(type: string) => rows.filter((o) => o.type === type).map((o) => ({ ...o.data, id: o.id }) as unknown as T)
  const notes = of<Note>('note')
  const notebooks = of<Notebook>('notebook')
  const tasks = of<Task>('task')
  const projects = of<Project>('project')
  const txns = of<Txn>('txn')
  const accounts = of<Account>('account')
  const categories = of<Category>('category')
  const noteIds = new Set(notes.map((n) => n.id))
  const txnIds = new Set(txns.map((t) => t.id))
  const allAtts = of<Attachment>('attachment')
  const noteAtts = allAtts.filter((a) => a.note_id && noteIds.has(a.note_id))
  const receiptAtts = allAtts.filter((a) => a.txn_id && txnIds.has(a.txn_id))
  const atts = [...noteAtts, ...receiptAtts]

  const entries: ZipEntry[] = []
  const paths = notePaths(notes, notebooks)
  for (const n of notes) entries.push({ name: paths.get(n.id)!, data: n.text ?? '' })

  const attPaths = new Map([...attachmentPaths(noteAtts), ...receiptPaths(receiptAtts, txns)])
  const receipts = new Map<string, string[]>()
  for (const a of receiptAtts) receipts.set(a.txn_id!, [...(receipts.get(a.txn_id!) ?? []), attPaths.get(a.id)!])
  const missing: string[] = []
  let done = 0
  for (const a of atts) {
    onProgress?.(done, atts.length)
    try {
      entries.push({ name: attPaths.get(a.id)!, data: await loadFile(a) })
    } catch {
      missing.push(a.name)
    }
    done++
  }
  onProgress?.(done, atts.length)

  entries.push({ name: 'Задачи.md', data: tasksMarkdown(tasks, projects) })
  entries.push({ name: 'Операции.csv', data: txnsCsv(txns, accounts, categories, receipts) })
  const objects = rows
    .filter((o) => !SKIP_TYPES.has(o.type))
    .map((o) => ({ type: o.type, id: o.id, data: Object.fromEntries(Object.entries(o.data).filter(([k]) => !SKIP_FIELDS.has(k))) }))
  entries.push({ name: 'data.json', data: JSON.stringify({ app: brand.name, format: 1, exported_at: new Date().toISOString(), objects }, null, 1) })
  entries.push({
    name: 'README.txt',
    data: [
      `Экспорт ${brand.name} от ${todayIso()}.`,
      '',
      'Заметки/ — Markdown, папки = блокноты. Папку можно открыть в Obsidian как хранилище: [[ссылки]] и ![[вложения]] работают.',
      'Задачи.md — все задачи списком (📅 срок, ⏫ приоритет, ✅ выполнено, 🔁 повтор).',
      'Операции.csv — для Excel и Google Таблиц: разделитель «;», дробная часть через запятую.',
      'Чеки/ — фото чеков, приложенных к операциям (путь — в столбце «Чек»).',
      'data.json — все данные целиком (счета, категории, проекты, настройки), в открытом виде.',
      '',
      'Файлы архива не зашифрованы — храните их бережно.',
      ...(missing.length ? ['', 'Не вошли вложения (не удалось скачать — нет связи?):', ...missing.map((m) => `- ${m}`)] : []),
    ].join('\r\n'),
  })

  const file = new File([zip(entries) as BlobPart], `${safeName(brand.name)} — экспорт ${todayIso()}.zip`, { type: 'application/zip' })
  return { file, counts: { notes: notes.length, tasks: tasks.length, txns: txns.length, files: atts.length - missing.length }, missing }
}

/** Отдать файл: на телефоне — через «Поделиться» (сохранить в Файлы), иначе — скачать. */
export async function saveFile(file: File): Promise<void> {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
