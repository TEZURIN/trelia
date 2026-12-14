// «Заметки»: поиск, блокноты, список по свежести. Новая заметка открывается сразу в правке.
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronRight, Folder, NotebookPen, Plus, Search } from 'lucide-react'

import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { Field } from '../components/fields'
import { todayIso } from '../money/stats'
import { newId, removeObj, save, useObjects } from '../store'
import { excerpt, highlight, plainText, search, useSearchIndex } from '../search/index'
import { toast } from '../toast'
import { snippet } from './format'
import { type Note, type Notebook, createNote, ensureDaily } from './model'
import { bookOptions, bookPath, childrenOf, subtree } from './notebooks'

const ALL = '__all'
const NONE = '__none'

function when(ms: number, today: string): string {
  if (!ms) return ''
  const d = new Date(ms)
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  if (iso === today) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(iso.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })
}

export function NotesPage() {
  const navigate = useNavigate()
  const notes = useObjects<Note>('note') ?? []
  const booksRaw = useObjects<Notebook>('notebook')
  const notebooks = (booksRaw ?? []).sort((a, b) => a.order - b.order)
  // Блокнот — в адресе (?book=): вкладка нижней панели может вести прямо в него. Переключение — без записи в историю.
  const [params, setParams] = useSearchParams()
  const asked = params.get('book') ?? ALL
  const book = asked === ALL || asked === NONE || !booksRaw || notebooks.some((b) => b.id === asked) ? asked : ALL
  const setBook = (k: string) => setParams(k === ALL ? {} : { book: k }, { replace: true })
  const [q, setQ] = useState('')
  const [bookDraft, setBookDraft] = useState<{ notebook?: Notebook; parent?: string } | null>(null)
  const today = todayIso()

  const needle = q.trim()
  // Поиск — общий индекс со стеммингом (search/): «ремонта» найдёт «ремонт»; порядок — по совпадению.
  const live = useSearchIndex(!!needle)
  const hits = needle && live ? new Map(search(live.index, needle, 'note').map((h, i) => [h.id, { ...h, rank: i }])) : null
  // Внутри блокнота — его заметки и вложенные блокноты папками; поиск — по всему поддереву.
  const inTree = book !== ALL && book !== NONE ? subtree(notebooks, book) : null
  const list = notes
    .filter((n) =>
      book === ALL ? true : book === NONE ? !n.notebook_id || !notebooks.some((b) => b.id === n.notebook_id) : needle ? inTree!.has(n.notebook_id ?? '') : n.notebook_id === book,
    )
    .filter((n) => (needle ? !!hits?.has(n.id) : !n.daily_date || (n.text ?? '').trim() || n.daily_date === today))
    .sort((a, b) => (hits ? hits.get(a.id)!.rank - hits.get(b.id)!.rank : b._updated - a._updated))
  const marked = (text: string, terms: Set<string>) => highlight(text, terms).map((s, i) => (s.hit ? <mark key={i}>{s.text}</mark> : s.text))
  const current = notebooks.find((b) => b.id === book)
  const path = current ? bookPath(notebooks, current.id) : []
  const folders = current && !needle ? childrenOf(notebooks, current.id) : []
  const countIn = (id: string) => {
    const ids = subtree(notebooks, id)
    return notes.filter((n) => n.notebook_id && ids.has(n.notebook_id)).length
  }

  return (
    <div className="page">
      <PageHeader
        title="Заметки"
        help="notes"
        actions={
          <button className="icon-btn" aria-label="Заметка дня" onClick={() => void ensureDaily(today).then((id) => navigate(`/notes/${id}`))}>
            <CalendarDays size={20} />
          </button>
        }
      />
      <label className="search-field">
        <Search size={18} aria-hidden />
        <input type="search" aria-label="Поиск по заметкам" placeholder="Поиск по заметкам" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
      </label>
      <div className="book-chips" role="radiogroup" aria-label="Блокнот">
        {[
          [ALL, 'Все'],
          ...childrenOf(notebooks, null).map((b) => [b.id, b.name]),
          [NONE, 'Без блокнота'],
        ].map(([k, label]) => (
          <button key={k} className="chip" role="radio" aria-checked={book === k || path[0]?.id === k} onClick={() => setBook(k)}>
            {label}
          </button>
        ))}
        <button className="chip" onClick={() => setBookDraft({})} aria-label="Новый блокнот">
          <Plus size={15} aria-hidden /> Блокнот
        </button>
      </div>
      {path.length > 1 && (
        <nav className="book-path" aria-label="Путь блокнота">
          {path.map((b, i) => (
            <span key={b.id}>
              {i > 0 && <ChevronRight size={14} aria-hidden />}
              {i < path.length - 1 ? (
                <button className="link-btn" onClick={() => setBook(b.id)}>
                  {b.name}
                </button>
              ) : (
                <b aria-current="page">{b.name}</b>
              )}
            </span>
          ))}
        </nav>
      )}
      {current && (
        <div className="book-actions">
          <button className="link-btn small" onClick={() => setBookDraft({ notebook: current })}>
            Изменить блокнот «{current.name}»
          </button>
          <button className="link-btn small" onClick={() => setBookDraft({ parent: current.id })}>
            <Plus size={14} aria-hidden /> Вложенный блокнот
          </button>
        </div>
      )}

      <button
        className="new-note"
        onClick={() => void createNote({ notebook_id: current?.id ?? null }).then((id) => navigate(`/notes/${id}`))}
      >
        <Plus size={18} aria-hidden /> Новая заметка
      </button>

      {folders.length > 0 && (
        <div className="card notes-list book-folders">
          {folders.map((b) => (
            <button key={b.id} className="row" onClick={() => setBook(b.id)}>
              <Folder size={18} className="note-ico" aria-hidden />
              <span className="grow ellipsis strong">{b.name}</span>
              <span className="sub num">{countIn(b.id)}</span>
              <ChevronRight size={18} className="faint" aria-hidden />
            </button>
          ))}
        </div>
      )}

      {list.length ? (
        <div className="card notes-list">
          {list.map((n) => (
            <button key={n.id} className="row note-row" onClick={() => navigate(`/notes/${n.id}`)}>
              {n.daily_date && <CalendarDays size={18} className="note-ico" aria-label="Заметка дня" />}
              <div className="grow">
                <div className="row-top">
                  <span className="ellipsis strong">{n.title ? (hits ? marked(n.title, hits.get(n.id)!.terms) : n.title) : 'Без названия'}</span>
                  <span className="sub num nowrap">{when(n._updated, today)}</span>
                </div>
                {hits ? (
                  <div className="sub hit-x">{marked(excerpt(plainText(n.text ?? ''), hits.get(n.id)!.terms) ?? (snippet(n.text) || 'Пусто'), hits.get(n.id)!.terms)}</div>
                ) : (
                  <div className="sub ellipsis">{snippet(n.text) || 'Пусто'}</div>
                )}
              </div>
            </button>
          ))}
        </div>
      ) : folders.length ? null : (
        <div className="empty card empty-note">
          <div className="empty-icon">
            <NotebookPen size={22} />
          </div>
          <h2>{needle ? 'Ничего не нашлось' : 'Заметок пока нет'}</h2>
          <p>{needle ? 'Попробуйте другое слово.' : 'Markdown, блокноты и [[ссылки]] на заметки, задачи и счета.'}</p>
        </div>
      )}

      <Sheet open={!!bookDraft} onClose={() => setBookDraft(null)} title={bookDraft?.notebook ? 'Блокнот' : 'Новый блокнот'}>
        {bookDraft && (
          <NotebookForm
            key={bookDraft.notebook?.id ?? `new:${bookDraft.parent ?? ''}`}
            notebook={bookDraft.notebook}
            parentId={bookDraft.parent}
            notebooks={notebooks}
            onDone={(id) => {
              setBookDraft(null)
              if (id) setBook(id)
            }}
            onDeleted={(parent) => {
              setBookDraft(null)
              setBook(parent ?? ALL)
            }}
          />
        )}
      </Sheet>
    </div>
  )
}

function NotebookForm({
  notebook,
  parentId,
  notebooks,
  onDone,
  onDeleted,
}: {
  notebook?: Notebook
  parentId?: string
  notebooks: Notebook[]
  onDone: (id?: string) => void
  onDeleted: (parent?: string) => void
}) {
  const [name, setName] = useState(notebook?.name ?? '')
  const [parent, setParent] = useState(notebook?.parent_id ?? parentId ?? '')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const id = notebook?.id ?? newId()
        const order = notebook && (notebook.parent_id ?? '') === parent ? notebook.order : Math.max(-1, ...childrenOf(notebooks, parent || null).map((b) => b.order)) + 1
        void save('notebook', id, { name: name.trim(), parent_id: parent || null, order })
        onDone(id)
      }}
    >
      <Field label="Название" value={name} onChange={(e) => setName(e.target.value)} placeholder="Работа, Дом, Учёба…" autoFocus={!notebook} />
      <label className="field">
        <span>Внутри блокнота</span>
        <select className="select" value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">— верхний уровень —</option>
          {bookOptions(notebooks, notebook?.id).map((b) => (
            <option key={b.id} value={b.id}>
              {'\u00a0\u00a0\u00a0'.repeat(b.depth) + b.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn btn-primary btn-block">Сохранить</button>
      {notebook && (
        <button
          type="button"
          className="btn btn-ghost btn-block danger-text"
          onClick={() => {
            // Вложенные блокноты поднимаются на уровень удалённого; заметки — «Без блокнота».
            const kids = childrenOf(notebooks, notebook.id)
            for (const k of kids) void save('notebook', k.id, { parent_id: notebook.parent_id ?? null })
            void removeObj(notebook.id)
            toast(kids.length ? 'Блокнот удалён: вложенные блокноты — уровнем выше, заметки — «Без блокнота»' : 'Блокнот удалён, заметки остались — «Без блокнота»')
            onDeleted(notebook.parent_id ?? undefined)
          }}
        >
          Удалить блокнот
        </button>
      )}
    </form>
  )
}
