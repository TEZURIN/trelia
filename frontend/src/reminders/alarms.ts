// Будильники напоминаний (SPEC.md 5.5). Сервер не знает сроков задач — устройство само вычисляет,
// когда и что напомнить, и отправляет серверу время и зашифрованный текст.
//   · задача со временем — в это время (по местному времени устройства);
//   · утренняя сводка — в выбранное время на каждый из ближайших дней, где что-то есть.
import { formatMoney } from '../money/currency'
import { stableUuid } from '../stableId'
import type { Task } from '../tasks/lists'
import { addDays } from '../tasks/recur'

export type Alarm = { id: string; fireAt: number; title: string; body: string; url: string; tag: string }
export type AlarmOpts = { now: number; digestTime: string | null; mainCurrency: string }

/** Наступившее недавно ещё отправляем: сервер пришлёт сразу (успели поставить задачу «на сейчас»). */
const GRACE_MS = 5 * 60_000
const AHEAD_DAYS = 60
const DIGEST_DAYS = 7
const MAX = 400

const localMs = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm).getTime()
}
const localIso = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many
}
const money = (t: Task, cur: string) => (t.amount ? formatMoney(t.amount, t.currency ?? cur) : '')

export function computeAlarms(tasks: Task[], { now, digestTime, mainCurrency }: AlarmOpts): Alarm[] {
  const open = tasks.filter((t) => !t.done_at && !t.parent_id && t.due_date)
  const out: Alarm[] = []
  const inWindow = (ms: number) => ms >= now - GRACE_MS && ms <= now + AHEAD_DAYS * 864e5

  for (const t of open) {
    if (!t.due_time) continue
    const fireAt = localMs(t.due_date!, t.due_time)
    if (!inWindow(fireAt)) continue
    const sum = money(t, mainCurrency)
    out.push({
      id: stableUuid(`task:${t.id}:${fireAt}`),
      fireAt,
      title: t.title || 'Задача',
      body: sum ? `Платёж ${sum}` : `Задача на ${t.due_time}`,
      url: '/tasks',
      tag: t.id,
    })
  }

  if (digestTime) {
    const today = localIso(now)
    for (let i = 0; i < DIGEST_DAYS; i++) {
      const day = addDays(today, i)
      const fireAt = localMs(day, digestTime)
      if (!inWindow(fireAt)) continue
      const list = open.filter((t) => (i === 0 ? t.due_date! <= day : t.due_date === day))
      if (!list.length) continue
      const names = list.map((t) => (t.amount ? `${t.title} — ${money(t, mainCurrency)}` : t.title))
      const shown = names.slice(0, 3).join(', ')
      const rest = names.length - 3
      out.push({
        id: stableUuid(`digest:${day}:${fireAt}`),
        fireAt,
        title: `На ${i === 0 ? 'сегодня' : 'день'}: ${list.length} ${plural(list.length, 'задача', 'задачи', 'задач')}`,
        body: rest > 0 ? `${shown} и ещё ${rest}` : shown,
        url: '/',
        tag: `digest:${day}`,
      })
    }
  }
  return out.sort((a, b) => a.fireAt - b.fireAt).slice(0, MAX)
}
