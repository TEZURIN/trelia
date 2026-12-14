// «Что приложение запомнило» (SPEC.md 2.4.1): выученные слова быстрого ввода — удалить по одному или все.
import { Trash2 } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import type { Category } from '../money/stats'
import { removeObj, useObjects } from '../store'
import { toast } from '../toast'
import { type ParseHint, TYPE_HITS } from './hints'

const KIND_NAME: Record<string, string> = { expense: 'расход', income: 'доход', task: 'задача', note: 'заметка' }

export function LearnedSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hints = (useObjects<ParseHint>('parse_hint') ?? []).sort((a, b) => b.last_used_at - a.last_used_at)
  const categories = new Map((useObjects<Category>('category') ?? []).map((c) => [c.id, c]))
  const describe = (h: ParseHint) =>
    h.kind === 'category'
      ? `категория «${categories.get(h.value)?.name ?? 'удалена'}»`
      : `тип «${KIND_NAME[h.value] ?? h.value}»${h.hits < TYPE_HITS ? ` — ещё ${TYPE_HITS - h.hits} исправление, чтобы включилось` : ''}`
  return (
    <Sheet open={open} onClose={onClose} title="Что приложение запомнило">
      <p className="muted small">
        Когда вы исправляете тип или категорию в быстром вводе, приложение запоминает слово. Это хранится зашифрованным и
        работает на всех ваших устройствах.
      </p>
      {hints.length ? (
        <>
          <div className="card pad-top-card">
            {hints.map((h) => (
              <div key={h.id} className="row">
                <div className="grow">
                  <div className="strong ellipsis">«{h.word ?? h.key}»</div>
                  <div className="sub">→ {describe(h)}</div>
                </div>
                <button className="icon-btn" aria-label={`Забыть «${h.word ?? h.key}»`} onClick={() => void removeObj(h.id)}>
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </div>
          <button
            className="btn btn-ghost btn-block danger-text pad-top"
            onClick={() => {
              for (const h of hints) void removeObj(h.id)
              toast('Приложение всё забыло — снова работают встроенные правила')
            }}
          >
            Забыть всё
          </button>
        </>
      ) : (
        <p className="muted pad-top">Пока ничего. Исправьте тип или категорию при быстром вводе — и здесь появится правило.</p>
      )}
    </Sheet>
  )
}
