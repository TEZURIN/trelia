// Файлы → то, что покажем перед импортом. Текст — UTF-8, а если он не читается как UTF-8 — Windows-1251
// (так выгружают многие российские банки). ZIP Todoist раскрывается, CSV в нём — проекты.
import { parseCsv } from './csv'
import { type ImportNote, parseEnex } from './enex'
import { type ImportProject, parseTodoistCsv, projectName } from './todoist'
import { isZip, unzip } from './zipread'

export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

const bytesOf = async (f: Blob) => new Uint8Array(await f.arrayBuffer())

export async function readTodoist(files: File[], today: string): Promise<ImportProject[]> {
  const csvs: { name: string; text: string }[] = []
  for (const f of files) {
    const b = await bytesOf(f)
    if (isZip(b)) {
      for (const z of await unzip(b)) if (/\.csv$/i.test(z.name)) csvs.push({ name: z.name, text: decodeText(z.data) })
    } else csvs.push({ name: f.name, text: decodeText(b) })
  }
  if (!csvs.length) throw new Error('В архиве нет CSV-файлов Todoist.')
  // Один проект в нескольких файлах (или «Inbox» и «Входящие») — сливаем.
  const byName = new Map<string, ImportProject>()
  for (const c of csvs) {
    const p = parseTodoistCsv(c.text, c.name, today)
    const k = p.inbox ? '\u0000inbox' : projectName(c.name).toLowerCase()
    const prev = byName.get(k)
    if (!prev) byName.set(k, p)
    else {
      const shift = prev.tasks.length
      prev.tasks.push(...p.tasks.map((t) => (t.parent !== undefined ? { ...t, parent: t.parent + shift } : t)))
      prev.unparsedDates += p.unparsedDates
    }
  }
  return [...byName.values()].filter((p) => p.tasks.length)
}

export async function readEvernote(files: File[]): Promise<{ name: string; notes: ImportNote[] }[]> {
  const out: { name: string; notes: ImportNote[] }[] = []
  for (const f of files) {
    const notes = parseEnex(decodeText(await bytesOf(f)))
    if (notes.length) out.push({ name: f.name.replace(/\.enex$/i, '').trim() || 'Evernote', notes })
  }
  return out
}

export type Table = { header: string[]; rows: string[][] }

export async function readTable(file: File): Promise<Table> {
  const [head = [], ...rows] = parseCsv(decodeText(await bytesOf(file)))
  const header = head.map((h) => h.trim())
  if (header.length < 2 || !rows.length) throw new Error('В файле нет таблицы: нужен CSV со строкой заголовков и операциями.')
  return { header, rows }
}
