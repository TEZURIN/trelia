// «Экспорт данных»: что войдёт в архив → «Собрать архив» (с ходом загрузки вложений) → файл сохраняется;
// итог — сколько чего вошло, пропущенные вложения, «Сохранить ещё раз».
import { useState } from 'react'
import { Download } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { Spinner } from '../components/fields'
import { formatSize } from '../attachments/model'
import { type ExportResult, buildExport, saveFile } from './run'

export function ExportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [res, setRes] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setError(null)
    setBusy('Собираем…')
    try {
      const r = await buildExport((d, t) => t && setBusy(`Вложения: ${d} из ${t}`))
      setRes(r)
      setBusy(null)
      await saveFile(r.file)
    } catch {
      setBusy(null)
      setError('Не получилось собрать архив — попробуйте ещё раз')
    }
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        onClose()
        setRes(null)
      }}
      title="Экспорт данных"
    >
      <div className="stack">
        {res ? (
          <>
            <p>
              Готово: заметок — {res.counts.notes}, задач — {res.counts.tasks}, операций — {res.counts.txns}, файлов — {res.counts.files}. Архив{' '}
              <span className="num">{formatSize(res.file.size)}</span>.
            </p>
            {res.missing.length > 0 && <p className="form-error">Не вошли вложения ({res.missing.length}): не удалось скачать — нет связи? Список — в README.txt.</p>}
            <button className="btn btn-primary btn-block" onClick={() => void saveFile(res.file)}>
              <Download size={18} aria-hidden /> Сохранить ещё раз
            </button>
          </>
        ) : (
          <>
            <p className="muted">Архив ZIP со всеми данными в открытом виде — чтобы хранить копию или перенести в другое приложение:</p>
            <ul className="export-list">
              <li>
                <b>Заметки</b> — Markdown по папкам блокнотов, с вложениями. Папку можно открыть в Obsidian.
              </li>
              <li>
                <b>Задачи.md</b> — все задачи списком, со сроками и повторами.
              </li>
              <li>
                <b>Операции.csv</b> — для Excel и Google Таблиц.
              </li>
              <li>
                <b>data.json</b> — всё целиком: счета, категории, проекты, настройки.
              </li>
            </ul>
            <p className="sub faint">Архив не зашифрован — храните его бережно. Удалённое (корзина) и история версий в него не входят.</p>
            {error && <p className="form-error">{error}</p>}
            <button className="btn btn-primary btn-block" disabled={!!busy} aria-busy={!!busy} onClick={() => void run()}>
              {busy ? (
                <>
                  <Spinner /> {busy}
                </>
              ) : (
                <>
                  <Download size={18} aria-hidden /> Собрать архив
                </>
              )}
            </button>
          </>
        )}
      </div>
    </Sheet>
  )
}
