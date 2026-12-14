// «Корзина»: удалённые задачи, заметки и операции за 30 дней. Вернуть — одним касанием (кнопка в строке);
// подробности и «Удалить навсегда» — в листе по нажатию на строку; «Очистить корзину» — с подтверждением.
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, ArrowLeftRight, CircleCheck, NotebookPen, RotateCcw, Trash2 } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { db } from '../db'
import { CategoryIcon } from '../money/CategoryIcon'
import { formatMoney } from '../money/currency'
import { slotVar } from '../money/palette'
import type { Category } from '../money/stats'
import { snippet } from '../notes/format'
import { useObjects } from '../store'
import { toast } from '../toast'
import { emptyTrash, purgeForever, restoreFromTrash } from './actions'
import { TRASH_DAYS, TRASH_TYPES, type TrashItem, type TrashType, daysLeft, trashItems } from './trash'

type Filter = 'all' | TrashType
const FILTERS: [Filter, string][] = [
  ['all', 'Всё'],
  ['task', 'Задачи'],
  ['note', 'Заметки'],
  ['txn', 'Операции'],
]
const KIND: Record<TrashType, string> = { task: 'Задача', note: 'Заметка', txn: 'Операция' }
const BACK: Record<TrashType, string> = { task: 'Задача возвращена', note: 'Заметка возвращена', txn: 'Операция возвращена' }

function when(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return `сегодня в ${d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
}

export function TrashPage() {
  const navigate = useNavigate()
  const rows = useLiveQuery(() => db.objects.where('type').anyOf([...TRASH_TYPES]).toArray(), [])
  const cats = new Map((useObjects<Category>('category') ?? []).map((c) => [c.id, c]))
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<TrashItem | null>(null)
  const [confirm, setConfirm] = useState<'one' | 'all' | null>(null)
  const [now] = useState(() => Date.now())
  const all = rows ? trashItems(rows, now) : []
  const list = filter === 'all' ? all : all.filter((i) => i.type === filter)
  const count = (t: TrashType) => all.filter((i) => i.type === t).length

  const describe = (i: TrashItem) => {
    const d = i.obj.data
    if (i.type === 'task') return { title: (d.title as string) || 'Без названия', sub: d.parent_id ? 'подзадача' : '' }
    if (i.type === 'note') return { title: (d.title as string) || 'Без названия', sub: snippet(d.text as string) }
    const c = d.category_id ? cats.get(d.category_id as string) : undefined
    const sign = d.kind === 'income' ? '+' : d.kind === 'expense' ? '−' : ''
    return {
      title: d.kind === 'transfer' ? 'Перевод' : (c?.name ?? 'Без категории'),
      sub: [d.comment as string, new Date(`${d.date as string}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · '),
      amount: `${sign}${formatMoney(d.amount as number, d.currency as string)}`,
      cat: c,
    }
  }

  const icon = (i: TrashItem) => {
    if (i.type === 'task') return <CircleCheck size={20} className="row-icon" aria-hidden />
    if (i.type === 'note') return <NotebookPen size={20} className="row-icon" aria-hidden />
    const c = describe(i).cat
    return (
      <span className="cat-ico xs" style={{ background: i.obj.data.kind === 'transfer' ? 'var(--c-gray)' : slotVar(c?.color ?? 'gray') }} aria-hidden>
        {i.obj.data.kind === 'transfer' ? <ArrowLeftRight size={14} /> : <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={14} />}
      </span>
    )
  }

  const restore = async (i: TrashItem) => {
    await restoreFromTrash(i.obj.id)
    setOpen(null)
    const to = i.type === 'note' ? `/notes/${i.obj.id}` : i.type === 'task' ? '/tasks' : '/money'
    toast(BACK[i.type], { action: { label: 'Открыть', onClick: () => navigate(to) } })
  }

  return (
    <div className="page">
      <header className="page-head">
        <Link to="/settings" className="icon-btn" aria-label="Назад">
          <ArrowLeft size={20} />
        </Link>
        <div className="grow">
          <h1>Корзина</h1>
          <div className="page-sub">Удалённое хранится {TRASH_DAYS} дней, потом стирается</div>
        </div>
      </header>

      {all.length > 0 && (
        <div className="book-chips" role="radiogroup" aria-label="Что показать">
          {FILTERS.map(([k, label]) =>
            k === 'all' || count(k) ? (
              <button key={k} className="chip" role="radio" aria-checked={filter === k} onClick={() => setFilter(k)}>
                {label}
                {k !== 'all' && <span className="num faint"> {count(k)}</span>}
              </button>
            ) : null,
          )}
        </div>
      )}

      {list.length ? (
        <div className="card trash-list">
          {list.map((i) => {
            const d = describe(i)
            return (
              <div key={i.obj.id} className="row trash-row">
                <button className="trash-main" onClick={() => setOpen(i)} aria-label={`${KIND[i.type]}: ${describe(i).title}, удалено ${when(i.at)}. Подробнее`}>
                  {icon(i)}
                  <div className="grow">
                    <div className="row-top">
                      <span className="ellipsis">{d.title}</span>
                      {'amount' in d && <span className="num strong">{d.amount}</span>}
                    </div>
                    {d.sub && <div className="sub ellipsis">{d.sub}</div>}
                    <div className="sub faint num">
                      {when(i.at)} · ещё{'\u00a0'}{daysLeft(i.at, now)}{'\u00a0'}дн.
                    </div>
                  </div>
                </button>
                <button className="icon-btn icon-btn-sm" aria-label={`Вернуть: ${d.title}`} onClick={() => void restore(i)}>
                  <RotateCcw size={18} />
                </button>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="empty card">
          <div className="empty-icon">
            <Trash2 size={22} />
          </div>
          <h2>Корзина пуста</h2>
          <p>Удалённые задачи, заметки и операции лежат здесь {TRASH_DAYS} дней — их можно вернуть.</p>
        </div>
      )}

      {all.length > 0 && (
        <button className="link-btn center-link danger-text" onClick={() => setConfirm('all')}>
          <Trash2 size={16} aria-hidden /> Очистить корзину
        </button>
      )}

      <Sheet
        open={!!open}
        onClose={() => {
          setOpen(null)
          setConfirm(null)
        }}
        title={open ? KIND[open.type] : ''}
      >
        {open && (
          <div className="stack">
            <div>
              <div className="strong">{describe(open).title}</div>
              {open.type === 'note' ? (
                <p className="muted trash-preview">{((open.obj.data.text as string) ?? '').slice(0, 400) || 'Пусто'}</p>
              ) : (
                <p className="muted">{[describe(open).sub, 'amount' in describe(open) ? describe(open).amount : ''].filter(Boolean).join(' · ')}</p>
              )}
              <p className="sub faint">
                Удалено {when(open.at)}. Сотрётся через {daysLeft(open.at, now)} дн.
              </p>
            </div>
            {confirm === 'one' ? (
              <>
                <p className="form-error">Стереть навсегда? Вернуть будет нельзя — и на других устройствах тоже.</p>
                <button
                  className="btn btn-danger btn-block"
                  onClick={() => {
                    void purgeForever(open.obj.id)
                    setOpen(null)
                    setConfirm(null)
                    toast('Стёрто навсегда')
                  }}
                >
                  Стереть
                </button>
                <button className="btn btn-ghost btn-block" onClick={() => setConfirm(null)}>
                  Отмена
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-primary btn-block" onClick={() => void restore(open)}>
                  <RotateCcw size={18} aria-hidden /> Вернуть
                </button>
                <button className="btn btn-ghost btn-block danger-text" onClick={() => setConfirm('one')}>
                  Удалить навсегда
                </button>
              </>
            )}
          </div>
        )}
      </Sheet>

      <Sheet open={confirm === 'all'} onClose={() => setConfirm(null)} title="Очистить корзину?">
        <p className="muted">Всё в корзине ({all.length}) сотрётся навсегда — здесь и на других устройствах. Вернуть будет нельзя.</p>
        <div className="stack" style={{ marginTop: 16 }}>
          <button
            className="btn btn-danger btn-block"
            onClick={() => {
              setConfirm(null)
              void emptyTrash().then((n) => toast(`Стёрто навсегда: ${n}`))
            }}
          >
            Очистить
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setConfirm(null)}>
            Отмена
          </button>
        </div>
      </Sheet>
    </div>
  )
}
