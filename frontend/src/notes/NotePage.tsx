// Заметка (макет 4): название, блокнот, правка (CodeMirror + Yjs) ↔ просмотр (Markdown с [[ссылками]]),
// «Упоминается в» — обратные ссылки. Текст сохраняется сам через 400 мс после правки;
// правки с других устройств вливаются в открытый документ, не сбивая курсор.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Ellipsis, Eye, History, Link2, Paperclip, PenLine, Trash2 } from 'lucide-react'
import type { EditorView } from '@codemirror/view'
import type * as Y from 'yjs'

import { AttachmentsBlock, Lightbox } from '../attachments/AttachmentsBlock'
import { prepareFile } from '../attachments/image'
import { type Attachment, MAX_FILE, addAttachment, embedOf, formatSize, isImage } from '../attachments/model'
import { downloadFile, fileUrl, statusOf } from '../attachments/useFile'

import { Sheet } from '../components/Sheet'
import { todayIso } from '../money/stats'
import { newId, removeObj, save, useObject, useObjects } from '../store'
import { applyNoteChecks } from '../tasks/actions'
import { dueLabel } from '../tasks/format'
import { toast } from '../toast'
import { checkChanges, itemToTask, linkItem } from './checklist'
import { extractLinks, titleKey } from './links'
import { type Note, type Notebook, createNote, renameNote, saveBody } from './model'
import { bookOptions, bookPath } from './notebooks'
import { type EmbedInfo, makeResolver, renderMarkdown, toggleItem } from './render'
import { useLinkTargets } from './targets'
import { applyState, docFromState, stateOf, ytext } from './ydoc'
import { VersionsSheet } from './Versions'

const NoteEditor = lazy(() => import('./Editor').then((m) => ({ default: m.NoteEditor })))
const SAVE_MS = 400

/** Своя копия экрана на каждую заметку: при переходе по [[ссылке]] состояние и документ Yjs
 *  не должны переехать из прошлой заметки в новую. */
export function NotePage() {
  const { id = '' } = useParams()
  return <NoteScreen key={id} id={id} />
}

function NoteScreen({ id }: { id: string }) {
  const note = useObject<Note>(id)
  const navigate = useNavigate()
  const notesRaw = useObjects<Note>('note')
  const notes = useMemo(() => notesRaw ?? [], [notesRaw])
  const notebooks = (useObjects<Notebook>('notebook') ?? []).sort((a, b) => a.order - b.order)
  const targets = useLinkTargets()
  const [doc, setDoc] = useState<Y.Doc | null>(null)
  const [mode, setMode] = useState<'edit' | 'view'>('edit')
  const [title, setTitle] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [lightbox, setLightbox] = useState<Attachment | null>(null)
  const savedTitle = useRef('')
  const fileInput = useRef<HTMLInputElement>(null)
  const editorView = useRef<EditorView | null>(null)
  const article = useRef<HTMLElement>(null)
  const allAtts = useObjects<Attachment>('attachment')
  const atts = useMemo(() => (allAtts ?? []).filter((a) => a.note_id === id).sort((a, b) => a.id.localeCompare(b.id)), [allAtts, id])

  // Документ создаётся один раз на заметку, дальше в него вливаются состояния из базы.
  const loaded = note !== undefined
  useEffect(() => {
    if (!loaded || !note || note.id !== id) return
    const d = docFromState(note.body_y)
    savedTitle.current = note.title
    setTitle(note.title)
    setMode(note.text?.trim() ? 'view' : 'edit')
    setDoc(d)
    let timer: ReturnType<typeof setTimeout> | undefined
    // Текст на последнем сохранении: с ним сравниваются галочки у пунктов-задач.
    let base = ytext(d).toString()
    const flush = () => {
      clearTimeout(timer)
      timer = undefined
      const text = ytext(d).toString()
      const changes = checkChanges(base, text)
      base = text
      void saveBody(id, stateOf(d)).then(() => applyNoteChecks(changes))
    }
    const onUpdate = (_u: Uint8Array, origin: unknown) => {
      if (origin === 'remote') {
        // Галочки, пришедшие с другого устройства или от самой задачи, — не наши: задачу не трогаем.
        if (!timer) base = ytext(d).toString()
        return
      }
      clearTimeout(timer)
      timer = setTimeout(flush, SAVE_MS)
    }
    d.on('update', onUpdate)
    return () => {
      d.off('update', onUpdate)
      if (timer) flush()
      d.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- новый документ только при смене заметки
  }, [id, loaded && !!note])

  // Пришло новое состояние (синхронизация) — влить в открытый документ.
  const bodyY = note?.body_y
  useEffect(() => {
    if (doc && bodyY) applyState(doc, bodyY)
  }, [doc, bodyY])

  const resolve = useMemo(() => makeResolver(targets), [targets])
  // ![[имя]] — сначала вложение этой заметки, потом любое с таким именем (как в Obsidian).
  const embeds = useMemo(() => {
    const byName = new Map<string, Attachment>()
    for (const a of [...(allAtts ?? []).filter((x) => x.note_id && x.note_id !== id), ...atts]) byName.set(a.name.toLowerCase(), a)
    return byName
  }, [allAtts, atts, id])
  const resolveEmbed = useMemo(
    () =>
      (name: string): EmbedInfo | undefined => {
        const a = embeds.get(name.toLowerCase())
        return a && { id: a.id, name: a.name, image: isImage(a.mime), size: formatSize(a.size), w: a.w, h: a.h }
      },
    [embeds],
  )
  const html = useMemo(() => (mode === 'view' ? renderMarkdown(note?.text ?? '', resolve, resolveEmbed) : ''), [mode, note?.text, resolve, resolveEmbed])
  const attById = useMemo(() => new Map([...embeds.values()].map((a) => [a.id, a])), [embeds])

  // Картинки в просмотре: байты расшифровываются на устройстве и подставляются после показа.
  useEffect(() => {
    const root = article.current
    if (!root) return
    let alive = true
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-att]')) {
      const a = attById.get(img.dataset.att!)
      if (!a) continue
      fileUrl(a)
        .then((url) => alive && (img.src = url))
        .catch((e) => {
          if (!alive) return
          img.classList.add('att-img-off')
          img.title = statusOf(e) === 'pending' ? 'Ещё загружается с другого устройства' : 'Откроется, когда появится связь'
        })
    }
    return () => {
      alive = false
    }
  }, [html, attById])
  const backlinks = useMemo(() => {
    if (!note?.title?.trim()) return []
    const key = titleKey(note.title)
    return notes.filter((n) => n.id !== id && extractLinks(n.text ?? '').some((l) => titleKey(l) === key))
  }, [notes, note?.title, id])

  // Пока заметка читается из базы — ничего не показываем: иначе введённое название затрётся загрузкой.
  if (note === undefined || (note && !doc)) return <div className="page note-page" aria-busy="true" />

  if (note === null) {
    return (
      <div className="page">
        <button className="link-btn back" onClick={() => navigate('/notes')}>
          <ArrowLeft size={18} aria-hidden /> Заметки
        </button>
        <p className="muted pad-top">Заметка удалена или ещё не пришла с другого устройства.</p>
      </div>
    )
  }

  const commitTitle = async () => {
    const next = (title ?? '').trim()
    const prev = savedTitle.current
    if (next === prev) return
    savedTitle.current = next
    const n = await renameNote(id, prev, next)
    if (n) toast(`Ссылки обновлены в ${n} ${n === 1 ? 'заметке' : 'заметках'}`)
  }

  // «Сделать задачей»: задача с датой и тегами из пункта, а пункт становится [[ссылкой]] на неё.
  const makeTask = async (item: string) => {
    const today = todayIso()
    const t = itemToTask(item, { today })
    if (!t.title || !doc) return
    const taskId = newId()
    await save('task', taskId, { title: t.title, note_md: '', priority: t.priority, due_date: t.due_date ?? null, due_time: t.due_time ?? null, tags: t.tags, recurrence: t.recurrence ?? null, end: t.recurrence ? { mode: 'never' } : null, paid: 0 })
    const text = ytext(doc)
    const next = linkItem(text.toString(), item, t.title, t.tags)
    if (next !== null) {
      const cur = text.toString()
      let a = 0
      while (a < cur.length && a < next.length && cur[a] === next[a]) a++
      let b = 0
      while (b < cur.length - a && b < next.length - a && cur[cur.length - 1 - b] === next[next.length - 1 - b]) b++
      doc.transact(() => {
        text.delete(a, cur.length - a - b)
        text.insert(a, next.slice(a, next.length - b))
      })
    }
    toast(t.due_date ? `Задача на ${dueLabel(t.due_date, today)}` : 'Задача во «Входящих»', {
      action: { label: 'Отменить', onClick: () => void removeObj(taskId) },
    })
  }

  /** Вставить текст отдельной строкой: в правке — в место курсора, в просмотре — в конец заметки. */
  const insertBlock = (block: string) => {
    const v = editorView.current
    if (mode === 'edit' && v) {
      const pos = v.state.selection.main.head
      const d = v.state.doc
      const ins = `${pos > 0 && d.sliceString(pos - 1, pos) !== '\n' ? '\n' : ''}${block}${pos < d.length && d.sliceString(pos, pos + 1) !== '\n' ? '\n' : ''}`
      v.dispatch({ changes: { from: pos, insert: ins }, selection: { anchor: pos + ins.length } })
      return
    }
    if (!doc) return
    const text = ytext(doc)
    const cur = text.toString()
    doc.transact(() => text.insert(cur.length, `${cur && !cur.endsWith('\n') ? '\n' : ''}${block}\n`))
  }

  const attach = async (files: File[]) => {
    const names: string[] = []
    for (const f of files) {
      if (!f.type.startsWith('image/') && f.size > MAX_FILE) {
        toast(`«${f.name}» больше 25 МБ — такой файл не прикрепить`)
        continue
      }
      const prepared = await prepareFile(f)
      if (prepared.data.length > MAX_FILE) {
        toast(`«${f.name}» больше 25 МБ — такой файл не прикрепить`)
        continue
      }
      names.push((await addAttachment({ note_id: id }, prepared)).name)
    }
    if (names.length) insertBlock(names.map(embedOf).join('\n'))
  }

  const onPreviewClick = async (e: React.MouseEvent) => {
    const el = e.target as HTMLElement
    const att = el.closest<HTMLElement>('[data-att]')
    if (att) {
      e.preventDefault()
      const a = attById.get(att.dataset.att!)
      if (!a) return
      if (isImage(a.mime)) setLightbox(a)
      else void downloadFile(a).catch(() => toast('Файл пока недоступен — нет связи или он ещё загружается'))
      return
    }
    const box = el.closest<HTMLInputElement>('input[data-check]')
    if (box && doc) {
      // Переключаем строку в тексте; просмотр перерисуется из него (а пункт-задача выполнит задачу при сохранении).
      e.preventDefault()
      const text = ytext(doc)
      const cur = text.toString()
      const next = toggleItem(cur, Number(box.dataset.check))
      if (next === null) return
      let at = 0
      while (cur[at] === next[at]) at++
      doc.transact(() => {
        text.delete(at, 1)
        text.insert(at, next[at])
      })
      return
    }
    const toTask = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-totask]')
    if (toTask) return void makeTask(toTask.dataset.totask!)
    const a = (e.target as HTMLElement).closest('a')
    if (!a) return
    if (a.dataset.internal !== undefined) {
      e.preventDefault()
      navigate(a.getAttribute('href')!)
    } else if (a.dataset.create) {
      e.preventDefault()
      const nid = await createNote({ title: a.dataset.create, notebook_id: note?.notebook_id ?? null })
      navigate(`/notes/${nid}`)
    }
  }

  return (
    <div className="page note-page">
      <header className="note-head">
        <button className="icon-btn" aria-label="Назад" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </button>
        <div className="grow" />
        <div className="seg seg-sm" role="radiogroup" aria-label="Режим">
          <button role="radio" aria-checked={mode === 'edit'} onClick={() => setMode('edit')}>
            <PenLine size={15} aria-hidden /> <span className="seg-label">Правка</span>
          </button>
          <button role="radio" aria-checked={mode === 'view'} onClick={() => setMode('view')}>
            <Eye size={15} aria-hidden /> <span className="seg-label">Просмотр</span>
          </button>
        </div>
        <button className="icon-btn" aria-label="Прикрепить файл" onClick={() => fileInput.current?.click()}>
          <Paperclip size={19} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          aria-label="Файлы для вложения"
          onChange={(e) => {
            const list = [...(e.target.files ?? [])]
            e.target.value = ''
            if (list.length) void attach(list)
          }}
        />
        <button className="icon-btn" aria-label="Ещё" onClick={() => setMenu(true)}>
          <Ellipsis size={20} />
        </button>
      </header>

      <textarea
        className="note-title"
        rows={1}
        aria-label="Название"
        placeholder={note?.daily_date ? 'Заметка дня' : 'Без названия'}
        value={title ?? ''}
        onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
        onBlur={() => void commitTitle()}
        onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
        readOnly={!!note?.daily_date}
      />
      <div className="note-meta">
        <label className="chip chip-select">
          <span>{note?.notebook_id && bookPath(notebooks, note.notebook_id).length ? bookPath(notebooks, note.notebook_id).map((b) => b.name).join(' › ') : 'Без блокнота'}</span>
          <select aria-label="Блокнот" value={note?.notebook_id ?? ''} onChange={(e) => void save('note', id, { notebook_id: e.target.value || null })}>
            <option value="">Без блокнота</option>
            {bookOptions(notebooks).map((b) => (
              <option key={b.id} value={b.id}>
                {'\u00a0\u00a0\u00a0'.repeat(b.depth) + b.name}
              </option>
            ))}
          </select>
        </label>
        {note?.tags?.map((t) => (
          <Link key={t} to={`/tags/${encodeURIComponent(t)}`} className="tag small">
            #{t}
          </Link>
        ))}
      </div>

      {mode === 'edit' ? (
        doc && (
          <Suspense fallback={<div className="note-editor muted">Загружаю редактор…</div>}>
            <NoteEditor doc={doc} targets={() => targets} onFiles={(f) => void attach(f)} onView={(v) => (editorView.current = v)} />
          </Suspense>
        )
      ) : note?.text?.trim() ? (
        // eslint-disable-next-line react/no-danger -- HTML прошёл DOMPurify (render.ts)
        <article ref={article} className="md" onClick={(e) => void onPreviewClick(e)} dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <button className="md md-empty" onClick={() => setMode('edit')}>
          Пусто. Нажмите, чтобы писать.
        </button>
      )}

      <AttachmentsBlock attachments={atts} onOpenImage={setLightbox} />
      <Lightbox att={lightbox} onClose={() => setLightbox(null)} />

      {backlinks.length > 0 && (
        <section className="backlinks">
          <h3 className="sec-title">
            <Link2 size={14} aria-hidden /> Упоминается в
          </h3>
          <div className="card">
            {backlinks.map((n) => (
              <button key={n.id} className="row" onClick={() => navigate(`/notes/${n.id}`)}>
                <div className="grow">
                  <div className="ellipsis strong">{n.title || 'Без названия'}</div>
                  <div className="sub ellipsis">{snippetAround(n.text ?? '', note?.title ?? '')}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <VersionsSheet noteId={id} current={note?.text ?? ''} open={versionsOpen} onClose={() => setVersionsOpen(false)} />
      <Sheet open={menu} onClose={() => setMenu(false)} title="Заметка">
        <button
          className="btn btn-soft btn-block"
          style={{ marginBottom: 10 }}
          onClick={() => {
            setMenu(false)
            setVersionsOpen(true)
          }}
        >
          <History size={18} aria-hidden /> История версий
        </button>
        <button
          className="btn btn-danger btn-block"
          onClick={() => {
            // В корзину; вложения остаются при ней (стираются, когда стирается заметка).
            void removeObj(id)
            setMenu(false)
            navigate('/notes', { replace: true })
            toast('Заметка в корзине', {
              action: {
                label: 'Отменить',
                onClick: () => void save('note', id, { deleted: false }),
              },
            })
          }}
        >
          <Trash2 size={18} aria-hidden /> Удалить заметку
        </button>
      </Sheet>
    </div>
  )
}

/** Строка вокруг упоминания — чтобы было видно, в каком контексте сослались. */
function snippetAround(text: string, title: string): string {
  const i = text.toLowerCase().indexOf(`[[${title.toLowerCase()}`)
  const line = i < 0 ? text.split('\n').find((l) => l.trim()) ?? '' : text.slice(text.lastIndexOf('\n', i) + 1, (text.indexOf('\n', i) + 1 || text.length + 1) - 1)
  return line.replace(/[#*_>`]/g, '').trim()
}
