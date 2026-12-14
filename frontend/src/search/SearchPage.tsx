// Экран поиска: одно поле, разделы-фильтры, результаты с подсветкой найденных слов.
// Запрос живёт в адресе (?q=…&in=…) — вернулись из заметки «Назад» и видим те же результаты.
// Анимаций нет: поиск открывают и набирают десятки раз в день.
import { useDeferredValue, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, CalendarDays, Clock, Hash, Search, X } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'

import { getMeta, setMeta } from '../db'
import { CategoryIcon } from '../money/CategoryIcon'
import { formatMoney } from '../money/currency'
import { slotVar } from '../money/palette'
import type { Account, Category, Txn } from '../money/stats'
import { TxnSheet, type TxnDraft } from '../money/TxnSheet'
import type { Note } from '../notes/model'
import { useObjects } from '../store'
import type { Project, Task } from '../tasks/lists'
import { TaskRow } from '../tasks/TaskRow'
import { type TaskDraft, TaskSheet } from '../tasks/TaskSheet'
import { type Hit, type Kind, excerpt, highlight, matchTags, plainText, search, useSearchIndex } from './index'

const KINDS: { key: Kind | null; label: string }[] = [
  { key: null, label: 'Все' },
  { key: 'task', label: 'Задачи' },
  { key: 'note', label: 'Заметки' },
  { key: 'txn', label: 'Деньги' },
]
const SECTION: Record<Kind, string> = { task: 'Задачи', note: 'Заметки', txn: 'Операции' }
const RECENT_KEY = 'search_recent'
const MAX_PER_SECTION = 5

function Marked({ text, terms }: { text: string; terms: Set<string> }) {
  return (
    <>
      {highlight(text, terms).map((s, i) => (s.hit ? <mark key={i}>{s.text}</mark> : s.text))}
    </>
  )
}

const shortDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: iso.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' })

async function remember(q: string) {
  const query = q.trim()
  if (!query) return
  const list = (await getMeta<string[]>(RECENT_KEY)) ?? []
  await setMeta(RECENT_KEY, [query, ...list.filter((x) => x.toLowerCase() !== query.toLowerCase())].slice(0, 8))
}

export function SearchPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const kindParam = params.get('in')
  const kind = KINDS.some((k) => k.key === kindParam) ? (kindParam as Kind) : null
  const query = useDeferredValue(q)
  const input = useRef<HTMLInputElement>(null)

  const live = useSearchIndex()
  const recent = useLiveQuery(() => getMeta<string[]>(RECENT_KEY), []) ?? []
  const notes = new Map((useObjects<Note>('note') ?? []).map((n) => [n.id, n]))
  const tasks = new Map((useObjects<Task>('task') ?? []).map((t) => [t.id, t]))
  const txns = new Map((useObjects<Txn>('txn') ?? []).map((t) => [t.id, t]))
  const projects = new Map((useObjects<Project>('project') ?? []).map((p) => [p.id, p]))
  const categories = new Map((useObjects<Category>('category') ?? []).map((c) => [c.id, c]))
  const accounts = useObjects<Account>('account') ?? []
  const accName = (id?: string) => accounts.find((a) => a.id === id)?.name ?? ''
  const [taskDraft, setTaskDraft] = useState<TaskDraft | null>(null)
  const [txnDraft, setTxnDraft] = useState<TxnDraft | null>(null)

  const set = (next: { q?: string; in?: Kind | null }) => {
    const p = new URLSearchParams()
    const nq = next.q ?? q
    const nk = next.in === undefined ? kind : next.in
    if (nq) p.set('q', nq)
    if (nk) p.set('in', nk)
    setParams(p, { replace: true })
  }

  const hits = live ? search(live.index, query) : []
  const counts = { task: 0, note: 0, txn: 0 } as Record<Kind, number>
  for (const h of hits) counts[h.kind]++
  const shown = kind ? hits.filter((h) => h.kind === kind) : hits
  const tags = live && !kind ? matchTags(live.docs, query) : []
  const open = () => void remember(q)

  const renderHit = (h: Hit) => {
    if (h.kind === 'note') {
      const n = notes.get(h.id)
      if (!n) return null
      const body = plainText(n.text ?? '')
      return (
        <Link key={h.id} to={`/notes/${n.id}`} className="row hit-row" onClick={open}>
          {n.daily_date && <CalendarDays size={18} className="note-ico" aria-label="Заметка дня" />}
          <div className="grow">
            <div className="ellipsis strong">{n.title ? <Marked text={n.title} terms={h.terms} /> : 'Без названия'}</div>
            <div className="sub hit-x">
              <Marked text={excerpt(body, h.terms) ?? (body.slice(0, 110) || 'Пусто')} terms={h.terms} />
            </div>
          </div>
        </Link>
      )
    }
    if (h.kind === 'task') {
      const t = tasks.get(h.id)
      if (!t) return null
      const x = excerpt(plainText(t.note_md ?? ''), h.terms)
      return (
        <TaskRow
          key={h.id}
          task={t}
          projects={projects}
          title={<Marked text={t.title} terms={h.terms} />}
          excerpt={x && <Marked text={x} terms={h.terms} />}
          onOpen={(task) => {
            open()
            setTaskDraft({ task })
          }}
        />
      )
    }
    const t = txns.get(h.id)
    if (!t) return null
    const c = t.category_id ? categories.get(t.category_id) : undefined
    const transfer = t.kind === 'transfer'
    const title = t.comment || (transfer ? 'Перевод' : (c?.name ?? 'Без категории'))
    const sub = [transfer ? `${accName(t.account_id)} → ${accName(t.to_account_id)}` : t.comment ? c?.name : null, transfer ? null : accName(t.account_id), shortDate(t.date)]
      .filter(Boolean)
      .join(' · ')
    const content = (
      <>
        <span className="cat-ico sm" style={{ background: transfer ? 'var(--c-gray)' : slotVar(c?.color ?? 'gray') }}>
          {transfer ? <ArrowLeftRight size={18} aria-hidden /> : <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={18} />}
        </span>
        <div className="grow">
          <div className="ellipsis">
            <Marked text={title} terms={h.terms} />
          </div>
          <div className="sub ellipsis">
            <Marked text={sub} terms={h.terms} />
          </div>
        </div>
        <span className={`num strong amt-${t.kind}`}>
          {t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : ''}
          {formatMoney(t.amount, t.currency)}
        </span>
      </>
    )
    return transfer ? (
      <div key={h.id} className="row hit-row">
        {content}
      </div>
    ) : (
      <button
        key={h.id}
        className="row hit-row"
        onClick={() => {
          open()
          setTxnDraft({ kind: t.kind as 'expense' | 'income', txn: t })
        }}
      >
        {content}
      </button>
    )
  }

  const section = (k: Kind, list: Hit[], limit?: number) => {
    if (!list.length) return null
    const cut = limit && list.length > limit + 1 ? list.slice(0, limit) : list
    return (
      <section key={k} aria-label={SECTION[k]}>
        <h3 className="sec-title">
          {SECTION[k]} <span className="num">{list.length}</span>
        </h3>
        <div className="card">{cut.map(renderHit)}</div>
        {cut.length < list.length && (
          <button className="link-btn small more-btn" onClick={() => set({ in: k })}>
            Показать все {list.length}
          </button>
        )}
      </section>
    )
  }

  return (
    <div className="page search-page">
      <header className="search-head">
        <button className="icon-btn" aria-label="Назад" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </button>
        <label className="search-field grow">
          <Search size={18} aria-hidden />
          <input
            ref={input}
            type="search"
            aria-label="Поиск"
            placeholder="Задачи, заметки, траты…"
            value={q}
            onChange={(e) => set({ q: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                open()
                input.current?.blur()
              }
            }}
            enterKeyHint="search"
            autoFocus
            autoComplete="off"
          />
          {q && (
            <button
              type="button"
              className="clear-btn"
              aria-label="Очистить"
              onClick={() => {
                set({ q: '' })
                input.current?.focus()
              }}
            >
              <X size={16} />
            </button>
          )}
        </label>
      </header>

      <div className="book-chips" role="radiogroup" aria-label="Где искать">
        {KINDS.map(({ key, label }) => (
          <button key={label} className="chip" role="radio" aria-checked={kind === key} onClick={() => set({ in: key })}>
            {label}
            {query.trim() && <span className="num chip-count">{key ? counts[key] : hits.length}</span>}
          </button>
        ))}
      </div>

      {!q.trim() ? (
        recent.length ? (
          <section aria-label="Недавние запросы">
            <div className="sec-row">
              <h3 className="sec-title">Недавние</h3>
              <button className="link-btn small" onClick={() => void setMeta(RECENT_KEY, [])}>
                Очистить
              </button>
            </div>
            <div className="card">
              {recent.map((r) => (
                <button key={r} className="row" onClick={() => set({ q: r })}>
                  <Clock size={18} className="faint" aria-hidden />
                  <span className="grow ellipsis">{r}</span>
                </button>
              ))}
            </div>
          </section>
        ) : (
          <p className="muted center pad-top search-hint">Ищет по задачам, заметкам и операциям — с любым окончанием слова. Поиск идёт на устройстве: запросы никуда не отправляются.</p>
        )
      ) : (
        <>
          {tags.length > 0 && (
            <div className="tag-hits">
              {tags.map((t) => (
                <Link key={t} to={`/tags/${encodeURIComponent(t)}`} className="chip" onClick={open}>
                  <Hash size={14} aria-hidden />
                  <span className="ellipsis">{t}</span>
                </Link>
              ))}
            </div>
          )}
          {!live ? null : shown.length === 0 ? (
            <div className="empty card">
              <h2>Ничего не нашлось</h2>
              <p>{kind ? 'Попробуйте искать во всех разделах.' : 'Попробуйте другое слово или его начало.'}</p>
              {kind && (
                <button className="btn btn-ghost" onClick={() => set({ in: null })}>
                  Искать везде
                </button>
              )}
            </div>
          ) : kind ? (
            section(kind, shown)
          ) : (
            // Разделы — в порядке лучшего совпадения: самое подходящее оказывается сверху.
            [...new Set(shown.map((h) => h.kind))].map((k) =>
              section(
                k,
                shown.filter((h) => h.kind === k),
                MAX_PER_SECTION,
              ),
            )
          )}
        </>
      )}

      <TaskSheet draft={taskDraft} onClose={() => setTaskDraft(null)} />
      <TxnSheet draft={txnDraft} onClose={() => setTxnDraft(null)} accounts={accounts} />
    </div>
  )
}
