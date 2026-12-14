// «Сегодня» (макет 1): задачи на сегодня и просроченные, платежи на неделю, траты за день,
// ежедневная заметка (появится с модулем заметок). И пока — заглушка «Заметок».
import { fitLen } from '../components/fields'
import { useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { NotebookPen, Plus, Sparkles } from 'lucide-react'

import type { ShellContext } from '../components/Shell'
import { PageHeader } from '../components/PageHeader'
import { FirstSteps } from '../onboarding/FirstSteps'
import { CategoryIcon } from '../money/CategoryIcon'
import { formatMoney } from '../money/currency'
import { toMain } from '../money/fx'
import { useFx } from '../money/fxStore'
import { useSession } from '../session'
import { useMoneySettings } from '../money/model'
import { slotVar } from '../money/palette'
import { type Account, type Category, type Txn, periodRange, todayIso } from '../money/stats'
import { type Note, dailyId, ensureDaily } from '../notes/model'
import { snippet } from '../notes/format'
import { useObject, useObjects } from '../store'
import { type Project, type Task, dueInRange, splitToday } from '../tasks/lists'
import { addDays } from '../tasks/recur'
import { monthIn } from '../tasks/format'
import { TaskRow } from '../tasks/TaskRow'
import { type TaskDraft, TaskSheet } from '../tasks/TaskSheet'

const todayTitle = (today: string) => {
  const s = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${today}T12:00:00`))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function TodayPage() {
  const { openQuickAdd } = useOutletContext<ShellContext>()
  const { main_currency: cur } = useMoneySettings()
  const tasks = useObjects<Task>('task') ?? []
  const txns = useObjects<Txn>('txn') ?? []
  const categories = new Map((useObjects<Category>('category') ?? []).map((c) => [c.id, c]))
  const accounts = new Map((useObjects<Account>('account') ?? []).map((a) => [a.id, a]))
  const projects = new Map((useObjects<Project>('project') ?? []).map((p) => [p.id, p]))
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const today = todayIso()
  const month = periodRange('month', today)

  const { overdue, today: todays } = splitToday(tasks.filter((t) => !t.amount), today)
  const payments = tasks
    .filter((t) => t.amount && !t.done_at && t.due_date && t.due_date <= addDays(today, 7))
    .sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  // «Сегодня потрачено» — свои траты: из бюджета группы — только записанные этим пользователем.
  const s = useSession()
  const myId = s.status === 'in' ? s.session.userId : ''
  const spent = txns.filter((t) => t.date === today && t.kind === 'expense' && (!t._space || t.by === myId))
  const fx = useFx()
  const spentSum = spent.reduce((n, t) => n + (toMain(t, cur, fx) ?? 0), 0)
  const toPay = dueInRange(tasks, month.from, month.to, cur, today, fx)

  return (
    <div className="page">
      <PageHeader title="Сегодня" sub={todayTitle(today)} help="today" />
      <button className="quick-bar" onClick={() => openQuickAdd()}>
        <Sparkles size={18} aria-hidden />
        Записать задачу, трату или мысль…
      </button>
      <FirstSteps today={today} openQuickAdd={openQuickAdd} />
      <div className="stats">
        <Link to="/money" className="stat">
          <div className="k">Потрачено сегодня</div>
          <div className="v num" style={fitLen(formatMoney(spentSum, cur))}>{formatMoney(spentSum, cur)}</div>
        </Link>
        <Link to="/tasks" className="stat">
          <div className="k">К оплате в {monthIn(today)}</div>
          <div className="v num" style={fitLen(formatMoney(toPay, cur))}>{formatMoney(toPay, cur)}</div>
        </Link>
      </div>

      <div className="sec-h">
        <h3 className="sec-title">Задачи{overdue.length + todays.length ? ` · ${overdue.length + todays.length}` : ''}</h3>
        <Link to="/tasks">Все</Link>
      </div>
      <div className="card">
        {[...overdue, ...todays].map((t) => (
          <TaskRow key={t.id} task={t} projects={projects} showDue={t.due_date !== today} onOpen={(task) => setDraft({ task })} />
        ))}
        <button className="add-row" onClick={() => setDraft({ defaults: { due_date: today } })}>
          <Plus size={18} aria-hidden /> Задача на сегодня
        </button>
      </div>

      {payments.length > 0 && (
        <>
          <div className="sec-h">
            <h3 className="sec-title">Платежи</h3>
          </div>
          <div className="card">
            {payments.map((t) => (
              <TaskRow key={t.id} task={t} projects={projects} onOpen={(task) => setDraft({ task })} />
            ))}
          </div>
        </>
      )}

      {spent.length > 0 && (
        <>
          <div className="sec-h">
            <h3 className="sec-title">Траты сегодня</h3>
            <Link to="/money">Все траты</Link>
          </div>
          <div className="card">
            {spent.map((t) => {
              const c = t.category_id ? categories.get(t.category_id) : undefined
              return (
                <div key={t.id} className="row">
                  <span className="cat-ico sm" style={{ background: slotVar(c?.color ?? 'gray') }}>
                    <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={18} />
                  </span>
                  <div className="grow">
                    <div className="ellipsis">{c?.name ?? 'Без категории'}</div>
                    <div className="sub ellipsis">{[t.comment, accounts.get(t.account_id)?.name].filter(Boolean).join(' · ')}</div>
                  </div>
                  <span className="num strong">{formatMoney(t.amount, t.currency)}</span>
                </div>
              )
            })}
          </div>
        </>
      )}

      <h3 className="sec-title">Заметка дня</h3>
      <DailyCard today={today} />
      <TaskSheet draft={draft} onClose={() => setDraft(null)} />
    </div>
  )
}

/** Заметка дня видна всегда, даже пустая — как приглашение написать (SPEC.md 2.4.4). */
function DailyCard({ today }: { today: string }) {
  const navigate = useNavigate()
  const note = useObject<Note>(dailyId(today))
  const lines = (note?.text ?? '').split('\n').filter((l) => l.trim()).slice(0, 4)
  const open = () => void ensureDaily(today).then((id) => navigate(`/notes/${id}`))
  return (
    <button className="daily" onClick={open}>
      <span className="daily-h">
        <NotebookPen size={16} aria-hidden /> {new Date(`${today}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
      </span>
      {lines.length ? (
        lines.map((l, i) => (
          <span key={i} className="daily-line">
            {snippet(l)}
          </span>
        ))
      ) : (
        <span className="daily-empty">Как прошёл день? Нажмите, чтобы написать.</span>
      )}
    </button>
  )
}
