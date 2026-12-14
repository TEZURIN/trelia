// Todoist: CSV проекта (TYPE, CONTENT, DESCRIPTION, PRIORITY, INDENT, …, DATE, DATE_LANG, …, DEADLINE) или
// резервная копия — ZIP с CSV на каждый проект (имя файла = название проекта). Выполненные задачи Todoist
// не выгружает. Приоритет 1 — самый важный, как у нас. INDENT 1 — задача, 2 и глубже — подзадача (у нас
// один уровень: глубже — к верхней задаче). Раздел (section) и метки (@метка в тексте) — теги.
// Комментарии (note) — в описание. Срок, который не разобрался, остаётся текстом в описании.
import type { Priority } from '../tasks/lists'
import { csvObjects } from './csv'
import { type Due, parseDue } from './dates'

export type ImportTask = {
  title: string
  note_md: string
  priority: Priority
  /** Номер верхней задачи в списке проекта. */
  parent?: number
  due?: Due
  tags: string[]
}
export type ImportProject = { name: string; inbox: boolean; tasks: ImportTask[]; unparsedDates: number }

/** Тег из произвольного названия: буквы, цифры, _ и -. */
export function tagOf(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\d_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}

const INBOX = /^(inbox|входящие)$/i

/** Название проекта из имени файла: без папок, расширения и хвоста « [123456]» (id в некоторых выгрузках). */
export function projectName(fileName: string): string {
  const base = fileName.split('/').pop()!.replace(/\.csv$/i, '')
  return base.replace(/\s*\[\d+\]$/, '').trim() || 'Todoist'
}

export function parseTodoistCsv(text: string, fileName: string, today: string): ImportProject {
  const { header, rows } = csvObjects(text)
  const col = (name: string) => header.find((h) => h.toUpperCase() === name) ?? name
  if (!header.some((h) => h.toUpperCase() === 'TYPE') || !header.some((h) => h.toUpperCase() === 'CONTENT')) {
    throw new Error(`«${fileName}» — не выгрузка Todoist: нет столбцов TYPE и CONTENT.`)
  }
  const name = projectName(fileName)
  const tasks: ImportTask[] = []
  const comments = new Map<number, string[]>()
  let section = ''
  let top = -1
  let unparsedDates = 0
  for (const r of rows) {
    const type = (r[col('TYPE')] ?? '').trim().toLowerCase()
    const content = (r[col('CONTENT')] ?? '').trim()
    if (type === 'section') {
      section = content
      continue
    }
    if (type === 'note') {
      if (tasks.length && content) comments.set(tasks.length - 1, [...(comments.get(tasks.length - 1) ?? []), content])
      continue
    }
    if (type !== 'task' || !content) continue
    const labels: string[] = []
    const title = content.replace(/(^|\s)@([\p{L}\d_-]+)/gu, (_, sp: string, l: string) => (labels.push(l.toLowerCase()), sp)).replace(/\s+/g, ' ').trim()
    const p = Number(r[col('PRIORITY')])
    const indent = Number(r[col('INDENT')]) || 1
    const rawDate = (r[col('DATE')] ?? '').trim()
    const due = rawDate ? parseDue(rawDate, today) : null
    if (rawDate && !due) unparsedDates++
    const deadline = (r[col('DEADLINE')] ?? '').trim()
    const lines = [(r[col('DESCRIPTION')] ?? '').trim()]
    if (rawDate && !due) lines.push(`Срок в Todoist: ${rawDate}`)
    if (deadline) lines.push(`Дедлайн в Todoist: ${deadline}`)
    const task: ImportTask = {
      title: title || content,
      note_md: lines.filter(Boolean).join('\n\n'),
      priority: (p >= 1 && p <= 4 ? p : 4) as Priority,
      ...(due ? { due } : {}),
      tags: [...new Set([...labels, ...(section ? [tagOf(section)] : [])].filter(Boolean))],
    }
    if (indent > 1 && top >= 0) task.parent = top
    else top = tasks.length
    tasks.push(task)
  }
  for (const [i, list] of comments) {
    const block = `**Комментарии:**\n\n${list.map((c) => `- ${c.replace(/\n/g, '\n  ')}`).join('\n')}`
    tasks[i].note_md = [tasks[i].note_md, block].filter(Boolean).join('\n\n')
  }
  return { name, inbox: INBOX.test(name), tasks, unparsedDates }
}
