// Срок задачи из Todoist: он выгружается фразой на языке аккаунта («every day», «Dec 25 10:00», «каждый
// понедельник»). Русские фразы разбирает быстрый ввод (quick/parse.ts) — засчитываем, только если фраза
// разобрана целиком; английские — здесь; ISO — тоже. Не вышло — null: исходный текст сохранится в задаче.
import { parseQuick } from '../quick/parse'
import { type Recurrence, addDays, weekday } from '../tasks/recur'

export type Due = { due_date: string; due_time?: string; recurrence?: Recurrence }

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const DAYS: Record<string, number> = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 }
const pad = (n: number) => String(n).padStart(2, '0')
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** «10:00», «10am», «at 6:30 pm» в конце строки → [остаток, HH:MM]. */
function cutTime(s: string): [string, string | undefined] {
  const m = /\s*(?:\bat\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*$/i.exec(s)
  if (!m || (!m[2] && !m[3])) return [s, undefined]
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (m[3]) {
    if (h < 1 || h > 12) return [s, undefined]
    h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0)
  }
  if (h > 23 || min > 59) return [s, undefined]
  return [s.slice(0, m.index).trim(), `${pad(h)}:${pad(min)}`]
}

const monthOf = (w: string) => MONTHS[w.slice(0, 3).toLowerCase()]
const dayOf = (w: string) => DAYS[w.slice(0, 3).toLowerCase()]

/** Первая дата повтора, не раньше сегодня. */
function firstDue(r: Recurrence, today: string): string {
  if (r.kind === 'weekly') {
    for (let i = 0; i < 7; i++) if (r.days.includes(weekday(addDays(today, i)))) return addDays(today, i)
  }
  if (r.kind === 'monthly') {
    let y = Number(today.slice(0, 4))
    let m = Number(today.slice(5, 7))
    const d = Math.min(r.day, daysIn(y, m))
    if (d >= Number(today.slice(8, 10))) return `${y}-${pad(m)}-${pad(d)}`
    m = m === 12 ? 1 : m + 1
    if (m === 1) y++
    return `${y}-${pad(m)}-${pad(Math.min(r.day, daysIn(y, m)))}`
  }
  return today
}

function englishRecurrence(rest: string, today: string): Recurrence | null {
  const s = rest.replace(/^every!?\s*/, '').trim()
  const bang = rest.startsWith('every!')
  if (/^(day|daily)$/.test(s) || rest === 'daily') return { kind: 'daily' }
  if (/^(weekday|workday)s?$/.test(s)) return { kind: 'weekly', days: [1, 2, 3, 4, 5] }
  if (/^(week|weekly)$/.test(s) || rest === 'weekly') return { kind: 'weekly', days: [weekday(today)] }
  if (/^(month|monthly)$/.test(s) || rest === 'monthly') return { kind: 'monthly', day: Number(today.slice(8, 10)) }
  if (/^(year|yearly|annually)$/.test(s) || rest === 'yearly') return { kind: 'yearly' }
  const n = /^(\d{1,2})(st|nd|rd|th)?$/.exec(s) ?? /^month on the (\d{1,2})(st|nd|rd|th)?$/.exec(s)
  if (n && Number(n[1]) >= 1 && Number(n[1]) <= 31) return { kind: 'monthly', day: Number(n[1]) }
  const after = /^(\d+) days?$/.exec(s)
  if (after && bang) return { kind: 'after', days: Number(after[1]) }
  const words = s.split(/\s*(?:,|\band\b)\s*/).filter(Boolean)
  if (words.length && words.every((w) => /^[a-z]+$/.test(w) && dayOf(w) && w.length >= 3)) {
    return { kind: 'weekly', days: [...new Set(words.map(dayOf))].sort() }
  }
  return null
}

function english(raw: string, today: string): Due | null {
  const [rest0, time] = cutTime(raw.trim())
  const rest = rest0.toLowerCase().replace(/\s+/g, ' ').replace(/,$/, '').trim()
  const due = (d: string | null): Due | null => (d ? { due_date: d, ...(time ? { due_time: time } : {}) } : null)
  if (rest === 'today' || (rest === '' && time)) return due(today)
  if (rest === 'tomorrow') return due(addDays(today, 1))
  if (rest === 'yesterday') return due(addDays(today, -1))
  if (/^(every|daily|weekly|monthly|yearly)/.test(rest)) {
    const r = englishRecurrence(rest, today)
    return r ? { ...due(firstDue(r, today))!, recurrence: r } : null
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rest)
  if (iso) return due(validDate(+iso[1], +iso[2], +iso[3]))
  const year = Number(today.slice(0, 4))
  const md = /^([a-z]{3,})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/.exec(rest)
  if (md && monthOf(md[1])) return due(validDate(md[3] ? +md[3] : year, monthOf(md[1]), +md[2]))
  const dm = /^(\d{1,2}) ([a-z]{3,})\.?(?: (\d{4}))?$/.exec(rest)
  if (dm && monthOf(dm[2])) return due(validDate(dm[3] ? +dm[3] : year, monthOf(dm[2]), +dm[1]))
  return null
}

function russian(raw: string, today: string): Due | null {
  const p = parseQuick(raw, { today, mainCurrency: 'RUB', categories: [], projects: [], hints: [], now: Date.parse(`${today}T12:00:00`) })
  if (p.title.trim() || !p.due_date || p.kind !== 'task') return null
  return { due_date: p.due_date, ...(p.due_time ? { due_time: p.due_time } : {}), ...(p.recurrence ? { recurrence: p.recurrence } : {}) }
}

export function parseDue(raw: string, today: string): Due | null {
  const s = raw.trim()
  if (!s) return null
  return /[а-яё]/i.test(s) ? russian(s, today) : english(s, today)
}
