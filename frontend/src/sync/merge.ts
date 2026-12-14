// Объект на устройстве: поля + отметка часов у каждого поля. Слияние — по полям, побеждает
// более поздняя отметка; при равных (одна и та же правка) значение одинаковое. Удаление — обычное
// поле `deleted`, так что слияние коммутативно и не зависит от порядка прихода версий.
import { mergeStates, textOf } from '../notes/ydoc'
import { type Hlc, type HlcString, compareHlc } from './hlc'

/** Поля, которые сливаются по содержимому, а не «побеждает поздняя правка». derive — производные поля. */
const FIELD_MERGERS: Record<string, { merge: (a: unknown, b: unknown) => unknown; derive?: (v: unknown) => Record<string, unknown> }> = {
  // Текст заметки — документ Yjs: сливаются обе правки (notes/ydoc.ts).
  body_y: { merge: (a, b) => mergeStates(a as string, b as string), derive: (v) => ({ text: textOf(v as string) }) },
}

export type Obj = {
  id: string
  type: string
  data: Record<string, unknown>
  clock: Record<string, HlcString>
}

export function applyPatch(prev: Obj | undefined, head: { id: string; type: string }, patch: Record<string, unknown>, hlc: Hlc): Obj {
  const data = { ...prev?.data }
  const clock = { ...prev?.clock }
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    data[k] = v
    clock[k] = hlc.tick()
  }
  return { id: head.id, type: head.type, data, clock }
}

export function merge(a: Obj, b: Obj): Obj {
  if (a.id !== b.id || a.type !== b.type) throw new Error(`слияние разных объектов: ${a.type}/${a.id} и ${b.type}/${b.id}`)
  const data: Record<string, unknown> = {}
  const clock: Record<string, HlcString> = {}
  for (const k of new Set([...Object.keys(a.clock), ...Object.keys(b.clock)])) {
    const ca = a.clock[k]
    const cb = b.clock[k]
    const fromB = ca === undefined || (cb !== undefined && compareHlc(cb, ca) > 0)
    data[k] = fromB ? b.data[k] : a.data[k]
    clock[k] = fromB ? cb : ca
    const m = FIELD_MERGERS[k]
    if (m && typeof a.data[k] === 'string' && typeof b.data[k] === 'string' && a.data[k] !== b.data[k]) {
      data[k] = m.merge(a.data[k], b.data[k])
      if (m.derive) {
        for (const [dk, dv] of Object.entries(m.derive(data[k]))) {
          data[dk] = dv
          clock[dk] = clock[k]
        }
      }
    }
  }
  // Производные поля могли быть перезаписаны значением «поздней» стороны — пересчитать от слитого.
  for (const [k, m] of Object.entries(FIELD_MERGERS)) {
    if (m.derive && typeof data[k] === 'string') for (const [dk, dv] of Object.entries(m.derive(data[k]))) data[dk] = dv
  }
  return { id: a.id, type: a.type, data, clock }
}

/** Самая поздняя отметка объекта — чтобы часы устройства не отставали от пришедших данных. */
export function maxClock(o: Obj): HlcString | undefined {
  let m: HlcString | undefined
  for (const c of Object.values(o.clock)) if (m === undefined || compareHlc(c, m) > 0) m = c
  return m
}
