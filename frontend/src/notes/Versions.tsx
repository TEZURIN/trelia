// «История версий» заметки: список снимков (свежие первыми) → просмотр «что изменилось с тех пор» по строкам
// или текст целиком → «Восстановить». Длинные неизменные куски свёрнуты.
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, ChevronRight, History, RotateCcw } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { toast } from '../toast'
import { restoreVersion } from './model'
import { type DiffLine, type NoteVersion, diffStats, lineDiff, noteVersions } from './versions'

const stamp = (ms: number) =>
  new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', ...(new Date(ms).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
const lines = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'строка' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'строки' : 'строк')

/** Неизменные строки дальше двух от правки — свёрнуты в «… N строк без изменений». */
function fold(d: DiffLine[]): (DiffLine | { op: 'fold'; n: number })[] {
  const near = (i: number) => d.slice(Math.max(0, i - 2), i + 3).some((l) => l.op !== 'same')
  const out: (DiffLine | { op: 'fold'; n: number })[] = []
  for (let i = 0; i < d.length; i++) {
    if (d[i].op !== 'same' || near(i)) out.push(d[i])
    else {
      const last = out[out.length - 1]
      if (last?.op === 'fold') last.n++
      else out.push({ op: 'fold', n: 1 })
    }
  }
  return out
}

export function VersionsSheet({ noteId, current, open, onClose }: { noteId: string; current: string; open: boolean; onClose: () => void }) {
  const versions = useLiveQuery(() => noteVersions(noteId), [noteId]) ?? []
  const [pick, setPick] = useState<NoteVersion | null>(null)
  const [whole, setWhole] = useState(false)
  const close = () => {
    setPick(null)
    onClose()
  }

  return (
    <Sheet open={open} onClose={close} title={pick ? `Версия от ${stamp(pick.at)}` : 'История версий'}>
      {pick ? (
        <div className="stack">
          <button className="link-btn small ver-back" onClick={() => setPick(null)}>
            <ArrowLeft size={16} aria-hidden /> Все версии
          </button>
          <div className="seg" role="tablist" aria-label="Как показать">
            <button role="tab" aria-selected={!whole} onClick={() => setWhole(false)}>
              Что изменилось
            </button>
            <button role="tab" aria-selected={whole} onClick={() => setWhole(true)}>
              Текст целиком
            </button>
          </div>
          {whole ? (
            <pre className="ver-text">{pick.text}</pre>
          ) : (
            <div className="ver-diff" aria-label="Разница с текущим текстом: минус — было в версии, плюс — добавлено после">
              {fold(lineDiff(pick.text, current)).map((l, i) =>
                l.op === 'fold' ? (
                  <div key={i} className="ver-fold">
                    … {l.n} {lines(l.n)} без изменений
                  </div>
                ) : (
                  <div key={i} className={`ver-${l.op}`}>
                    <span aria-hidden>{l.op === 'add' ? '+' : l.op === 'del' ? '−' : ' '}</span>
                    {l.text || ' '}
                  </div>
                ),
              )}
            </div>
          )}
          <p className="sub faint">Минус — было в этой версии, плюс — появилось после.</p>
          <button
            className="btn btn-primary btn-block"
            disabled={pick.text === current}
            onClick={() => {
              void restoreVersion(noteId, pick).then(() => toast('Версия восстановлена — прежний текст сохранён в истории'))
              close()
            }}
          >
            <RotateCcw size={18} aria-hidden /> {pick.text === current ? 'Совпадает с текущим текстом' : 'Восстановить эту версию'}
          </button>
        </div>
      ) : versions.length ? (
        <>
          <p className="muted small">Версия сохраняется перед каждым новым сеансом правки (после 10 минут тишины). Хранятся последние 30.</p>
          <div className="card ver-list">
            {versions.map((v, i) => {
              const s = diffStats(lineDiff(v.text, i === 0 ? current : versions[i - 1].text))
              return (
                <button key={v.id} className="row" onClick={() => setPick(v)}>
                  <History size={20} className="row-icon" aria-hidden />
                  <div className="grow">
                    <div className="num">{stamp(v.at)}</div>
                    <div className="sub ellipsis">{v.text.split('\n').find((l) => l.trim()) ?? ''}</div>
                  </div>
                  <span className="sub num ver-stat">
                    {s.add > 0 && <span className="ver-plus">+{s.add}</span>} {s.del > 0 && <span className="ver-minus">−{s.del}</span>}
                  </span>
                  <ChevronRight size={18} className="faint" aria-hidden />
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="empty">
          <div className="empty-icon">
            <History size={22} />
          </div>
          <h2>Версий пока нет</h2>
          <p>Версия сохраняется перед новым сеансом правки — после 10 минут без изменений.</p>
        </div>
      )}
    </Sheet>
  )
}
