// История версий заметки. Текст — документ Yjs, а он не хранит удалённое, поэтому версии — отдельные объекты
// note_version {note_id, title, text, at} (шифруются и синхронизируются как всё остальное). Снимок делается перед
// новым сеансом правки: когда текст в базе не менялся SESSION_MS и в последней версии его ещё нет.
import { db } from '../db'
import { newId, save } from '../store'
import { purgePatch } from '../trash/trash'

export const SESSION_MS = 10 * 60_000
export const KEEP_VERSIONS = 30

export type NoteVersion = { id: string; note_id: string; title: string; text: string; at: number }

export function shouldSnapshot(last: Pick<NoteVersion, 'text' | 'title'> | undefined, prevText: string, prevAt: number, now: number): boolean {
  if (!prevText.trim()) return false
  if (now - prevAt < SESSION_MS) return false
  return last?.text !== prevText
}

/** Версии сверх KEEP_VERSIONS (самые старые). */
export function toPrune<T extends { at: number }>(versions: T[]): T[] {
  return [...versions].sort((a, b) => b.at - a.at).slice(KEEP_VERSIONS)
}

export type DiffLine = { op: 'same' | 'add' | 'del'; text: string }

/** Разница по строкам (наибольшая общая подпоследовательность): было a, стало b. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a.split('\n')
  const y = b.split('\n')
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0))
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      out.push({ op: 'same', text: x[i++] })
      j++
    } else if (j >= y.length || (i < x.length && dp[i + 1][j] >= dp[i][j + 1])) out.push({ op: 'del', text: x[i++] })
    else out.push({ op: 'add', text: y[j++] })
  }
  return out
}

export function diffStats(d: DiffLine[]): { add: number; del: number } {
  return { add: d.filter((l) => l.op === 'add').length, del: d.filter((l) => l.op === 'del').length }
}

// ---------- база ----------

export async function noteVersions(noteId: string): Promise<NoteVersion[]> {
  return (await db.objects.where('type').equals('note_version').toArray())
    .filter((o) => !o.data.deleted && o.data.note_id === noteId)
    .map((o) => ({ ...(o.data as Omit<NoteVersion, 'id'>), id: o.id }))
    .sort((a, b) => b.at - a.at)
}

/** Сохранить версию и убрать лишние старые (стираются, как в корзине). */
export async function addVersion(noteId: string, title: string, text: string, at: number): Promise<void> {
  await save('note_version', newId(), { note_id: noteId, title, text, at })
  for (const v of toPrune(await noteVersions(noteId))) {
    const row = await db.objects.get(v.id)
    if (row) await save('note_version', v.id, purgePatch(row.data))
  }
}

/** Перед сохранением нового текста: не пора ли снять версию со старого. prevAt — когда старый текст записан. */
export async function snapshotBeforeSave(noteId: string, now = Date.now()): Promise<void> {
  const row = await db.objects.get(noteId)
  if (!row || row.data.deleted) return
  const prevText = (row.data.text as string | undefined) ?? ''
  const c = row.clock.text ?? row.clock.body_y
  const prevAt = c ? Number(c.split(':')[0]) : 0
  if (now - prevAt < SESSION_MS) return // быстрый выход: пишут подряд
  const [last] = await noteVersions(noteId)
  if (shouldSnapshot(last, prevText, prevAt, now)) await addVersion(noteId, (row.data.title as string) ?? '', prevText, prevAt)
}

/** Стереть версии заметки (заметку стёрли из корзины). */
export async function purgeVersions(noteId: string): Promise<void> {
  for (const v of await noteVersions(noteId)) {
    const row = await db.objects.get(v.id)
    if (row) await save('note_version', v.id, purgePatch(row.data))
  }
}
