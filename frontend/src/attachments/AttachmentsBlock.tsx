// Вложения под текстом заметки: картинки — плитками, файлы — строками. Нажатие на картинку —
// просмотр на весь экран, на файл — скачать. Видно, что ещё не загрузилось на сервер.
import { useEffect, useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CloudOff, Download, File, FileText, ImageOff, LoaderCircle, Paperclip, X } from 'lucide-react'

import { db } from '../db'
import { toast } from '../toast'
import { type Attachment, formatSize, isImage, removeAttachment, restoreAttachment } from './model'
import { type FileStatus, downloadFile, useFileUrl } from './useFile'

const STATUS_TEXT: Record<FileStatus, string> = {
  loading: 'Открываю…',
  ready: '',
  pending: 'Ещё загружается с другого устройства',
  offline: 'Откроется, когда появится связь',
  error: 'Не удалось открыть',
}

export function AttachmentsBlock({ attachments, onOpenImage }: { attachments: Attachment[]; onOpenImage: (a: Attachment) => void }) {
  const ids = attachments.map((a) => a.id)
  const rows = useLiveQuery(() => db.files.bulkGet(ids), [ids.join()]) ?? []
  const local = new Map(rows.filter(Boolean).map((r) => [r!.id, r!]))
  if (!attachments.length) return null
  const images = attachments.filter((a) => isImage(a.mime))
  const files = attachments.filter((a) => !isImage(a.mime))

  const remove = (a: Attachment) => {
    void removeAttachment(a.id)
    toast(`Вложение «${a.name}» удалено`, { action: { label: 'Отменить', onClick: () => void restoreAttachment(a.id) } })
  }
  const upload = (a: Attachment) => {
    const r = local.get(a.id)
    if (r?.state !== 'upload') return null
    return r.error ? (
      <span className="att-state err" title={r.error}>
        <CloudOff size={13} aria-hidden /> {r.error}
      </span>
    ) : (
      <span className="att-state">
        <LoaderCircle size={13} className="spin" aria-hidden /> Загружается
      </span>
    )
  }

  return (
    <section className="attachments" aria-label="Вложения">
      <h3 className="sec-title">
        <Paperclip size={14} aria-hidden /> Вложения <span className="num">{attachments.length}</span>
      </h3>
      {images.length > 0 && (
        <div className="att-grid">
          {images.map((a) => (
            <div key={a.id} className="att-tile">
              <Thumb att={a} onOpen={() => onOpenImage(a)} />
              {upload(a)}
              <button className="att-del" aria-label={`Удалить «${a.name}»`} onClick={() => remove(a)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="card">
          {files.map((a) => (
            <div key={a.id} className="row att-row">
              <button className="grow att-open" onClick={() => void downloadFile(a).catch(() => toast('Файл пока недоступен — нет связи или он ещё загружается'))}>
                {a.mime === 'application/pdf' || a.mime.startsWith('text/') ? <FileText size={20} aria-hidden /> : <File size={20} aria-hidden />}
                <span className="grow">
                  <span className="ellipsis strong">{a.name}</span>
                  <span className="sub">
                    {formatSize(a.size)} {upload(a)}
                  </span>
                </span>
                <Download size={18} className="faint" aria-hidden />
              </button>
              <button className="icon-btn icon-btn-sm" aria-label={`Удалить «${a.name}»`} onClick={() => remove(a)}>
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export function Thumb({ att, onOpen }: { att: Attachment; onOpen: () => void }) {
  const { url, status } = useFileUrl(att)
  return (
    <button className="att-thumb" onClick={onOpen} aria-label={`Открыть «${att.name}»`} disabled={!url}>
      {url ? (
        <img src={url} alt="" />
      ) : status === 'loading' ? (
        <LoaderCircle size={20} className="spin faint" aria-hidden />
      ) : (
        <span className="att-thumb-msg" title={STATUS_TEXT[status]}>
          <ImageOff size={20} aria-hidden />
        </span>
      )}
    </button>
  )
}

/** Картинка на весь экран. Закрыть — крестик, Esc или нажатие на фон. */
export function Lightbox({ att, onClose }: { att: Attachment | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (att && !d.open) d.showModal()
    else if (!att && d.open) d.close()
  }, [att])
  const { url, status } = useFileUrl(att ?? undefined)
  return (
    <dialog ref={ref} className="lightbox" aria-label={att?.name ?? 'Просмотр'} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      {att && (
        <>
          <div className="lb-bar">
            <span className="ellipsis">{att.name}</span>
            <button className="icon-btn" aria-label="Скачать" onClick={() => void downloadFile(att)}>
              <Download size={18} />
            </button>
            <button className="icon-btn" aria-label="Закрыть" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
          {url ? <img src={url} alt={att.name} onClick={onClose} /> : <p className="lb-msg">{STATUS_TEXT[status]}</p>}
        </>
      )}
    </dialog>
  )
}
