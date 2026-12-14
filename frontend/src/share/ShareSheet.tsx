// «Сохранить как» для присланного через «Поделиться» (inbox.ts): быстрый ввод с этим текстом, заметка
// (текст, ссылка, файлы — вложениями), задача (заголовок + описание), расход по фото чека.
// Ничего не сохраняется само — только по нажатию; «Закрыть» выбрасывает присланное.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckSquare, File as FileIcon, FileText, Link2, ReceiptText, Sparkles } from 'lucide-react'

import { prepareFile } from '../attachments/image'
import { MAX_FILE, addAttachment, embedOf, formatSize, isImage } from '../attachments/model'
import { Sheet } from '../components/Sheet'
import { createNote } from '../notes/model'
import { newId, removeObj, save } from '../store'
import { toast } from '../toast'
import { type Shared, dropShare, sharedBody, sharedTask } from './inbox'

export function ShareSheet({ shared, onClose, onQuickAdd }: { shared: Shared | null; onClose: () => void; onQuickAdd: (text: string) => void }) {
  return (
    <Sheet open={!!shared} onClose={() => shared && void dropShare(shared.id).then(onClose)} title="Сохранить">
      {shared && <ShareForm key={shared.id} shared={shared} onClose={onClose} onQuickAdd={onQuickAdd} />}
    </Sheet>
  )
}

function Preview({ file }: { file: File }) {
  const url = useMemo(() => (isImage(file.type) ? URL.createObjectURL(file) : null), [file])
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  return (
    <div className="share-file">
      {url ? <img src={url} alt="" /> : <FileIcon size={20} aria-hidden />}
      <span className="grow ellipsis">{file.name}</span>
      <span className="faint num">{formatSize(file.size)}</span>
    </div>
  )
}

function ShareForm({ shared, onClose, onQuickAdd }: { shared: Shared; onClose: () => void; onQuickAdd: (text: string) => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const body = sharedBody(shared)
  const task = sharedTask(shared)
  const files = shared.files.filter((f) => f.size <= MAX_FILE)
  const tooBig = shared.files.length - files.length
  const receipt = files.length === 1 && isImage(files[0].type) ? files[0] : null
  const hasText = !!body || !!shared.title.trim()

  const done = async (go?: () => void) => {
    await dropShare(shared.id)
    onClose()
    go?.()
  }

  const asNote = async () => {
    setBusy(true)
    try {
      const id = newId()
      const names: string[] = []
      for (const f of files) names.push((await addAttachment({ note_id: id }, await prepareFile(f))).name)
      // Заголовок взят из первой строки — в тексте её не повторяем.
      const rest = shared.title.trim() ? body : task.note_md
      const text = [rest, ...names.map(embedOf)].filter(Boolean).join('\n\n')
      await createNote({ id, title: body || shared.title.trim() ? task.title : 'Файлы', text })
      await done(() => navigate(`/notes/${id}`))
      toast('Заметка создана')
    } finally {
      setBusy(false)
    }
  }

  const asTask = async () => {
    const id = newId()
    await save('task', id, { title: task.title, note_md: task.note_md, due_date: null, due_time: null, priority: 4, project_id: null, tags: [], recurrence: null, end: null, paid: 0 })
    await done()
    toast('Задача во «Входящих»', { action: { label: 'Отменить', onClick: () => void removeObj(id) } })
  }

  return (
    <div className="stack share-form">
      <div className="card share-preview">
        {shared.title.trim() && <div className="strong">{shared.title.trim()}</div>}
        {body && <p className="share-text">{body}</p>}
        {!body && shared.url && (
          <p className="share-text">
            <Link2 size={14} aria-hidden /> {shared.url}
          </p>
        )}
        {files.map((f, i) => (
          <Preview key={i} file={f} />
        ))}
        {tooBig > 0 && <p className="small danger-text">Не войдёт файлов: {tooBig} — больше {formatSize(MAX_FILE)}.</p>}
        {!hasText && !files.length && <p className="muted">Ничего не пришло — попробуйте поделиться ещё раз.</p>}
      </div>

      <div className="card">
        {hasText && (
          <button className="row" disabled={busy} onClick={() => void done(() => onQuickAdd(body || shared.title))}>
            <Sparkles size={20} className="row-icon" aria-hidden />
            <div className="grow">
              <div>Быстрый ввод</div>
              <div className="sub">Сам поймёт: задача, расход или заметка</div>
            </div>
          </button>
        )}
        {(hasText || files.length > 0) && (
          <button className="row" disabled={busy} onClick={() => void asNote()}>
            <FileText size={20} className="row-icon" aria-hidden />
            <div className="grow">
              <div>Заметка</div>
              <div className="sub">{files.length ? `Текст и ${files.length === 1 ? 'файл' : `файлы (${files.length})`}` : 'Текст и ссылка как есть'}</div>
            </div>
          </button>
        )}
        {hasText && (
          <button className="row" disabled={busy} onClick={() => void asTask()}>
            <CheckSquare size={20} className="row-icon" aria-hidden />
            <div className="grow">
              <div>Задача</div>
              <div className="sub ellipsis">{task.title}</div>
            </div>
          </button>
        )}
        {receipt && (
          <button className="row" disabled={busy} onClick={() => void done(() => navigate('/money', { state: { scan: receipt } }))}>
            <ReceiptText size={20} className="row-icon" aria-hidden />
            <div className="grow">
              <div>Расход по чеку</div>
              <div className="sub">Сумма и дата — из QR-кода</div>
            </div>
          </button>
        )}
      </div>
    </div>
  )
}
