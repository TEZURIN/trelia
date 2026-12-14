// Поиск по задачам, заметкам и операциям — только на устройстве (SPEC.md 5.4): индекс MiniSearch
// строится из расшифрованных объектов в IndexedDB и держится в памяти; сервер запросов не видит.
// Индекс общий для экрана поиска и списка заметок; при каждом изменении базы он сверяется с объектами
// (добавить новое, заменить изменённое, убрать удалённое), а не строится заново.
import MiniSearch from 'minisearch'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'

import { db } from '../db'
import { currencyDigits } from '../money/currency'
import { normalizeTerm } from './stem'

export type Kind = 'task' | 'note' | 'txn'
export type SearchDoc = { id: string; kind: Kind; title: string; body: string; tags: string; extra: string; done?: boolean }
type Row = { id: string; type: string; data: Record<string, unknown> }

const SOURCE_TYPES = ['task', 'note', 'txn', 'project', 'category', 'account']
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const tagsOf = (v: unknown) => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : [])

/** Markdown → обычный текст: без заголовков, маркеров списков, чек-боксов, [[ ]] и выделения. */
export function plainText(md: string): string {
  return md
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(#{1,6}\s|[-*+]\s(\[[ xX]\]\s)?|>\s?|\d+\.\s)/, '')
        .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
        .replace(/\[\[|\]\]|[*_`~]/g, '')
        .trim(),
    )
    .filter(Boolean)
    .join(' · ')
}

/** Сумма как её набирают: 25000 копеек → «250», 1050 центов → «10.5». */
const amountWords = (minor: unknown, currency: unknown) =>
  typeof minor === 'number' ? String(minor / 10 ** currencyDigits(str(currency) || 'RUB')) : ''

/** Документы для индекса из объектов базы (удалённые пропускаются). */
export function buildDocs(rows: Row[]): SearchDoc[] {
  const live = rows.filter((r) => !r.data.deleted)
  const names = new Map(live.filter((r) => r.type !== 'task' && r.type !== 'note' && r.type !== 'txn').map((r) => [r.id, str(r.data.name)]))
  const name = (id: unknown) => (typeof id === 'string' ? (names.get(id) ?? '') : '')
  const docs: SearchDoc[] = []
  for (const { id, type, data: d } of live) {
    const tags = tagsOf(d.tags).join(' ')
    if (type === 'note') {
      docs.push({ id, kind: 'note', title: str(d.title), body: plainText(str(d.text)), tags, extra: '' })
    } else if (type === 'task') {
      docs.push({
        id,
        kind: 'task',
        title: str(d.title),
        body: plainText(str(d.note_md)),
        tags,
        extra: [name(d.project_id), name(d.category_id), amountWords(d.amount, d.currency)].filter(Boolean).join(' '),
        done: !!d.done_at,
      })
    } else if (type === 'txn') {
      const category = name(d.category_id)
      const transfer = d.kind === 'transfer'
      docs.push({
        id,
        kind: 'txn',
        title: str(d.comment) || (transfer ? 'Перевод' : category),
        body: '',
        tags,
        extra: [category, name(d.account_id), name(d.to_account_id), amountWords(d.amount, d.currency)].filter(Boolean).join(' '),
      })
    }
  }
  return docs
}

function createIndex() {
  return new MiniSearch<SearchDoc>({
    fields: ['title', 'body', 'tags', 'extra'],
    storeFields: ['kind', 'done'],
    processTerm: (t) => normalizeTerm(t) ?? false,
    searchOptions: {
      boost: { title: 3, tags: 2, extra: 1.5 },
      prefix: true,
      fuzzy: (term) => (term.length > 5 ? 0.2 : false),
      combineWith: 'AND',
      // Выполненные задачи — ниже открытых.
      boostDocument: (_id, _term, stored) => (stored?.done ? 0.5 : 1),
    },
  })
}

let mini = createIndex()
const signatures = new Map<string, string>()

/** Привести индекс в соответствие с документами. */
export function syncIndex(docs: SearchDoc[]): MiniSearch<SearchDoc> {
  const seen = new Set<string>()
  for (const doc of docs) {
    seen.add(doc.id)
    const sig = JSON.stringify(doc)
    const old = signatures.get(doc.id)
    if (old === sig) continue
    if (old === undefined) mini.add(doc)
    else mini.replace(doc)
    signatures.set(doc.id, sig)
  }
  for (const id of [...signatures.keys()])
    if (!seen.has(id)) {
      mini.discard(id)
      signatures.delete(id)
    }
  return mini
}

/** Сбросить индекс (тесты, выход). */
export function resetIndex() {
  mini = createIndex()
  signatures.clear()
}

export type Hit = { id: string; kind: Kind; score: number; terms: Set<string> }

export function search(index: MiniSearch<SearchDoc>, query: string, kind?: Kind): Hit[] {
  if (!query.trim()) return []
  return index.search(query, kind ? { filter: (r) => r.kind === kind } : undefined).map((r) => ({ id: String(r.id), kind: r.kind as Kind, score: r.score, terms: new Set(r.terms) }))
}

export type Segment = { text: string; hit: boolean }
const WORD = /[\p{L}\p{N}]+/gu

/** Разбить текст на куски, отметив слова, чья основа совпала с найденной. */
export function highlight(text: string, terms: Set<string>): Segment[] {
  const out: Segment[] = []
  let last = 0
  for (const m of text.matchAll(WORD)) {
    const norm = normalizeTerm(m[0])
    if (!norm || !terms.has(norm)) continue
    if (m.index > last) out.push({ text: text.slice(last, m.index), hit: false })
    out.push({ text: m[0], hit: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false })
  return out
}

/** Отрывок вокруг первого совпадения (около max знаков); нет совпадения — null. */
export function excerpt(text: string, terms: Set<string>, max = 110): string | null {
  for (const m of text.matchAll(WORD)) {
    const norm = normalizeTerm(m[0])
    if (!norm || !terms.has(norm)) continue
    let start = Math.max(0, m.index - Math.floor(max / 3))
    if (start > 0) {
      const space = text.indexOf(' ', start)
      start = space >= 0 && space < m.index ? space + 1 : m.index
    }
    let end = Math.min(text.length, start + max)
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end)
      if (space > m.index + m[0].length) end = space
    }
    return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
  }
  return null
}

/** Теги, начинающиеся с запроса («#рем», «рем» → ремонт). */
export function matchTags(docs: SearchDoc[], query: string): string[] {
  const q = query.trim().replace(/^#/, '').toLowerCase().replace(/ё/g, 'е')
  if (!q || /\s/.test(q)) return []
  const all = new Set(docs.flatMap((d) => (d.tags ? d.tags.split(' ') : [])).map((t) => t.toLowerCase()))
  return [...all].filter((t) => t.replace(/ё/g, 'е').startsWith(q)).sort()
}

/** Живой индекс для экрана. enabled = false — объекты не читаются и индекс не трогается. */
export function useSearchIndex(enabled = true): { index: MiniSearch<SearchDoc>; docs: SearchDoc[] } | null {
  const docs = useLiveQuery(
    async () => (enabled ? buildDocs((await db.objects.where('type').anyOf(SOURCE_TYPES).toArray()) as Row[]) : null),
    [enabled],
  )
  return useMemo(() => (docs ? { index: syncIndex(docs), docs } : null), [docs])
}
