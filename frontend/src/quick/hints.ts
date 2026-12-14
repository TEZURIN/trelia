// Обучение быстрого ввода на исправлениях (SPEC.md 2.4.1) — только на устройстве.
// Подсказка parse_hint — обычная зашифрованная запись и синхронизируется между устройствами.
// id выводится из вида и слова: два устройства, выучившие одно слово, правят одну и ту же запись.
import { stableUuid } from '../stableId'
import type { QuickKind } from './parse'

export type ParseHint = {
  id: string
  kind: 'category' | 'type'
  /** Основа слова (stem). */
  key: string
  /** Слово, как его написали в первый раз, — для списка «Что приложение запомнило». */
  word?: string
  /** category_id или тип записи. */
  value: string
  hits: number
  /** мс */
  last_used_at: number
}

const DAY = 864e5
/** Через сколько дней исправление весит вдвое меньше: свежие важнее старых. */
export const HALF_LIFE_DAYS = 90
/** Сколько одинаковых исправлений типа нужно, чтобы приложение стало предлагать этот тип. */
export const TYPE_HITS = 2

export const weight = (h: ParseHint, now: number) => h.hits * 0.5 ** (Math.max(0, now - h.last_used_at) / DAY / HALF_LIFE_DAYS)

/** Выученная категория для слов фразы: побеждает самая «тяжёлая» (частая и свежая) подсказка. */
export function bestCategoryHint(hints: ParseHint[], stems: string[], now: number): string | undefined {
  let best: ParseHint | undefined
  for (const h of hints) if (h.kind === 'category' && stems.includes(h.key) && (!best || weight(h, now) > weight(best, now))) best = h
  return best?.value
}

/** Выученный тип для ключевого слова — после TYPE_HITS одинаковых исправлений, пока не устарел. */
export function typeHint(hints: ParseHint[], keyword: string | undefined, now: number): QuickKind | undefined {
  if (!keyword) return undefined
  const h = hints.find((x) => x.kind === 'type' && x.key === keyword)
  return h && h.hits >= TYPE_HITS && weight(h, now) >= TYPE_HITS / 2 ? (h.value as QuickKind) : undefined
}

/** Детерминированный id подсказки: одно и то же слово на двух устройствах — одна запись. */
export const hintId = (kind: ParseHint['kind'], key: string): string => stableUuid(`${kind}:${key}`)

export type Suggested = { kind: QuickKind; category_id?: string; keyword?: string; word?: string; stems: string[] }
export type Final = { kind: QuickKind; category_id?: string }

/**
 * Что запомнить после сохранения. Исправили категорию — подсказка для ключевого слова сразу;
 * исправили тип — счётчик для ключевого слова (сработает со второго раза). Возвращает записи целиком.
 */
export function learn(suggested: Suggested, final: Final, hints: ParseHint[], now: number): ParseHint[] {
  const out: ParseHint[] = []
  const upsert = (kind: ParseHint['kind'], key: string, value: string) => {
    const id = hintId(kind, key)
    const cur = hints.find((h) => h.id === id)
    out.push({ id, kind, key, word: suggested.word ?? cur?.word ?? key, value, hits: cur && cur.value === value ? cur.hits + 1 : 1, last_used_at: now })
  }
  if (!suggested.keyword) return out
  if (final.kind !== suggested.kind) upsert('type', suggested.keyword, final.kind)
  const money = final.kind === 'expense' || final.kind === 'income' || final.kind === 'task'
  if (money && final.category_id && final.category_id !== suggested.category_id) upsert('category', suggested.keyword, final.category_id)
  return out
}
