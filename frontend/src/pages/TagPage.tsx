// Страница тега (SPEC.md 2.4.3): #ремонт собирает задачи, заметки и операции; сверху — сколько потрачено.
import { fitLen } from '../components/fields'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Hash } from 'lucide-react'

import { CategoryIcon } from '../money/CategoryIcon'
import { formatMoney } from '../money/currency'
import { toMain } from '../money/fx'
import { useFx } from '../money/fxStore'
import { useMoneySettings } from '../money/model'
import { slotVar } from '../money/palette'
import type { Category, Txn } from '../money/stats'
import { snippet } from '../notes/format'
import type { Note } from '../notes/model'
import { useObjects } from '../store'
import { type Project, type Task, sortTasks } from '../tasks/lists'
import { TaskRow } from '../tasks/TaskRow'
import { type TaskDraft, TaskSheet } from '../tasks/TaskSheet'

const has = (tags: string[] | undefined, tag: string) => !!tags?.some((t) => t.toLowerCase() === tag)

export function TagPage() {
  const tag = decodeURIComponent(useParams().tag ?? '').toLowerCase()
  const navigate = useNavigate()
  const { key } = useLocation()
  const { main_currency: cur } = useMoneySettings()
  const tasks = (useObjects<Task>('task') ?? []).filter((t) => has(t.tags, tag))
  const notes = (useObjects<Note>('note') ?? []).filter((n) => has(n.tags, tag)).sort((a, b) => b._updated - a._updated)
  const txns = (useObjects<Txn>('txn') ?? []).filter((t) => has(t.tags, tag)).sort((a, b) => b.date.localeCompare(a.date))
  const categories = new Map((useObjects<Category>('category') ?? []).map((c) => [c.id, c]))
  const projects = new Map((useObjects<Project>('project') ?? []).map((p) => [p.id, p]))
  const [draft, setDraft] = useState<TaskDraft | null>(null)

  const open = sortTasks(tasks.filter((t) => !t.done_at && !t.parent_id))
  const done = tasks.filter((t) => t.done_at && !t.parent_id)
  const fx = useFx()
  const expenses = txns.filter((t) => t.kind === 'expense')
  const spent = expenses.reduce((n, t) => n + (toMain(t, cur, fx) ?? 0), 0)
  const otherCur = expenses.some((t) => toMain(t, cur, fx) === null)
  const empty = !tasks.length && !notes.length && !txns.length

  return (
    <div className="page">
      <header className="note-head">
        <button className="icon-btn" aria-label="Назад" onClick={() => (key === 'default' ? navigate('/') : navigate(-1))}>
          <ArrowLeft size={20} />
        </button>
      </header>
      <h1 className="tag-title">
        <Hash size={26} aria-hidden />
        {tag}
      </h1>
      <div className="stats">
        <div className="stat">
          <div className="k">Потрачено</div>
          <div className="v num" style={fitLen(formatMoney(spent, cur))}>{formatMoney(spent, cur)}</div>
          {otherCur && <div className="sub small">без операций, для которых нет курса</div>}
        </div>
        <div className="stat">
          <div className="k">Задач открыто</div>
          <div className="v num">{open.length}</div>
          {done.length > 0 && <div className="sub small">и выполнено {done.length}</div>}
        </div>
      </div>

      {empty && <p className="muted center pad-top">С тегом #{tag} пока ничего нет.</p>}

      {open.length > 0 && (
        <>
          <h3 className="sec-title">Задачи</h3>
          <div className="card">
            {open.map((t) => (
              <TaskRow key={t.id} task={t} projects={projects} onOpen={(task) => setDraft({ task })} />
            ))}
          </div>
        </>
      )}

      {notes.length > 0 && (
        <>
          <h3 className="sec-title">Заметки</h3>
          <div className="card">
            {notes.map((n) => (
              <Link key={n.id} to={`/notes/${n.id}`} className="row">
                <div className="grow">
                  <div className="ellipsis strong">{n.title || 'Без названия'}</div>
                  <div className="sub ellipsis">{snippet(n.text ?? '')}</div>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}

      {txns.length > 0 && (
        <>
          <h3 className="sec-title">Операции</h3>
          <div className="card">
            {txns.map((t) => {
              const c = t.category_id ? categories.get(t.category_id) : undefined
              return (
                <div key={t.id} className="row">
                  <span className="cat-ico sm" style={{ background: slotVar(c?.color ?? 'gray') }}>
                    <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={18} />
                  </span>
                  <div className="grow">
                    <div className="ellipsis">{t.comment || c?.name || 'Без категории'}</div>
                    <div className="sub ellipsis">{[c?.name, new Date(`${t.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className={`num strong ${t.kind === 'income' ? 'amount-income' : ''}`}>
                    {t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : ''}
                    {formatMoney(t.amount, t.currency)}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
      <TaskSheet draft={draft} onClose={() => setDraft(null)} />
    </div>
  )
}
