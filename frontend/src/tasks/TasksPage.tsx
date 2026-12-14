// «Задачи»: Сегодня (с просроченными) · Предстоящее (7 дней по дням, макет 3) · Проекты (Входящие + свои) · Готово.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarClock, ChevronRight, CircleCheck, Inbox, Plus, Users } from 'lucide-react'

import { INBOX } from '../components/nav'
import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { Field } from '../components/fields'
import { SLOTS, slotVar } from '../money/palette'
import { todayIso } from '../money/stats'
import { useSpaces } from '../spaces/actions'
import { moveProject, newId, removeObj, save, useObjects } from '../store'
import { toast } from '../toast'
import { type Project, type Task, groupUpcoming, sortTasks, splitToday } from './lists'
import { addDays } from './recur'
import { TaskRow } from './TaskRow'
import { type TaskDraft, TaskSheet } from './TaskSheet'

type Tab = 'today' | 'upcoming' | 'projects' | 'done'
const TABS: [Tab, string][] = [
  ['today', 'Сегодня'],
  ['upcoming', 'Предстоящее'],
  ['projects', 'Проекты'],
  ['done', 'Готово'],
]

export function TasksPage() {
  const tasks = useObjects<Task>('task') ?? []
  const notes = useObjects<{ id: string; tags?: string[] }>('note') ?? []
  const txns = useObjects<{ id: string; tags?: string[] }>('txn') ?? []
  const all = useObjects<Project>('project')
  const projectsList = (all ?? []).filter((p) => !p.archived).sort((a, b) => a.order - b.order)
  const projects = new Map(projectsList.map((p) => [p.id, p]))
  const [tabState, setTab] = useState<Tab>('today')
  // Открытый проект — в адресе (?project=): «Назад» возвращает к списку, а вкладка панели ведёт прямо в проект.
  const [params, setParams] = useSearchParams()
  const asked = params.get('project')
  // Проект удалили или убрали в архив — показываем список проектов.
  const projectId = asked && (asked === INBOX || !all || projects.has(asked)) ? asked : null
  const setProjectId = (id: string | null) => setParams(id ? { project: id } : {})
  const tab: Tab = asked ? 'projects' : tabState
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const [projectDraft, setProjectDraft] = useState<{ project?: Project } | null>(null)
  const today = todayIso()
  const subCount = new Map<string, number>()
  for (const t of tasks) if (t.parent_id && !t.done_at) subCount.set(t.parent_id, (subCount.get(t.parent_id) ?? 0) + 1)

  const row = (t: Task, showDue = true) => <TaskRow key={t.id} task={t} projects={projects} subtasks={subCount.get(t.id)} showDue={showDue} onOpen={(task) => setDraft({ task })} />
  const addRow = (defaults: Partial<Task>, label = 'Добавить задачу') => (
    <button className="add-row" onClick={() => setDraft({ defaults })}>
      <Plus size={18} aria-hidden /> {label}
    </button>
  )

  let body: React.ReactNode
  if (tab === 'today') {
    const { overdue, today: list } = splitToday(tasks, today)
    body = (
      <>
        {overdue.length > 0 && (
          <>
            <div className="day-h">
              <span>Просрочено</span>
              <button
                className="link-btn small"
                onClick={() => {
                  for (const t of overdue) if (!t.amount) void save('task', t.id, { due_date: today })
                  toast('Перенесено на сегодня (платежи остались на своих датах)')
                }}
              >
                Всё на сегодня
              </button>
            </div>
            <div className="card">{overdue.map((t) => row(t))}</div>
          </>
        )}
        <div className="day-h">
          <span>Сегодня</span>
          <span className="faint">{new Date(`${today}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
        </div>
        <div className="card">
          {list.map((t) => row(t, false))}
          {addRow({ due_date: today })}
        </div>
        {!overdue.length && !list.length && <p className="muted center small pad-top">На сегодня всё чисто.</p>}
      </>
    )
  } else if (tab === 'upcoming') {
    const groups = groupUpcoming(tasks, today, 7)
    body = (
      <>
        {groups.map((g) => (
          <section key={g.date}>
            <div className="day-h">
              <span>{g.date === today ? 'Сегодня' : g.date === addDays(today, 1) ? 'Завтра' : cap(new Date(`${g.date}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'long' }))}</span>
              <span className="faint">{new Date(`${g.date}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            </div>
            <div className="card">{g.tasks.map((t) => row(t, false))}</div>
          </section>
        ))}
        {!groups.length && <Empty text="На ближайшую неделю задач нет." />}
        <div className="card pad-top-card">{addRow({ due_date: addDays(today, 1) }, 'Задача на завтра')}</div>
      </>
    )
  } else if (tab === 'projects') {
    if (projectId && projectId !== INBOX && !projects.has(projectId)) {
      body = null // проекты ещё читаются с устройства
    } else if (projectId) {
      const p = projectId === INBOX ? null : projects.get(projectId)
      const list = sortTasks(tasks.filter((t) => !t.done_at && !t.parent_id && (p ? t.project_id === p.id : !t.project_id || !projects.has(t.project_id))))
      body = (
        <>
          <div className="day-h">
            <button className="link-btn back" onClick={() => { setTab('projects'); setProjectId(null) }}>
              <ArrowLeft size={18} aria-hidden /> Проекты
            </button>
            {p && (
              <button className="link-btn small" onClick={() => setProjectDraft({ project: p })}>
                Изменить
              </button>
            )}
          </div>
          <h2 className="project-title">
            {p ? <span className="dot" style={{ background: slotVar(p.color) }} /> : <Inbox size={20} aria-hidden />}
            {p?.name ?? 'Входящие'}
          </h2>
          <div className="card">
            {list.map((t) => row(t))}
            {addRow({ project_id: p?.id })}
          </div>
        </>
      )
    } else {
      const tagCount = new Map<string, number>()
      for (const x of [...tasks.filter((t) => !t.done_at), ...notes, ...txns]) for (const tg of x.tags ?? []) tagCount.set(tg, (tagCount.get(tg) ?? 0) + 1)
      const tagList = [...tagCount].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      const count = (pid: string | null) => tasks.filter((t) => !t.done_at && !t.parent_id && (pid ? t.project_id === pid : !t.project_id || !projects.has(t.project_id))).length
      body = (
        <div className="card">
          <button className="row" onClick={() => setProjectId(INBOX)}>
            <Inbox size={20} className="row-icon" aria-hidden />
            <span className="grow">Входящие</span>
            <span className="sub num">{count(null) || ''}</span>
            <ChevronRight size={18} className="faint" aria-hidden />
          </button>
          {projectsList.map((p) => (
            <button key={p.id} className="row" onClick={() => setProjectId(p.id)}>
              <span className="dot" style={{ background: slotVar(p.color) }} aria-hidden />
              <span className="grow">{p.name}</span>
              {p._space && <Users size={16} className="shared-mark" aria-label="Общий" />}
              <span className="sub num">{count(p.id) || ''}</span>
              <ChevronRight size={18} className="faint" aria-hidden />
            </button>
          ))}
          <button className="add-row" onClick={() => setProjectDraft({})}>
            <Plus size={18} aria-hidden /> Новый проект
          </button>
        </div>
      )
      if (tagList.length)
        body = (
          <>
            {body}
            <h3 className="sec-title">Теги</h3>
            <div className="card tag-cloud">
              {tagList.map(([tg, n]) => (
                <Link key={tg} to={`/tags/${encodeURIComponent(tg)}`} className="chip">
                  <span className="tag">#{tg}</span>
                  <span className="n num">{n}</span>
                </Link>
              ))}
            </div>
          </>
        )
    }
  } else {
    const done = tasks
      .filter((t) => t.done_at && !t.parent_id)
      .sort((a, b) => b.done_at!.localeCompare(a.done_at!))
      .slice(0, 100)
    body = done.length ? <div className="card">{done.map((t) => row(t))}</div> : <Empty text="Выполненные задачи появятся здесь." />
  }

  return (
    <div className="page">
      <PageHeader title="Задачи" help="tasks" />
      <div className="seg tabs-seg" role="tablist" aria-label="Списки задач">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (asked) setProjectId(null) }}>
            {label}
          </button>
        ))}
      </div>
      {body}
      <TaskSheet draft={draft} onClose={() => setDraft(null)} />
      <ProjectSheet draft={projectDraft} onClose={() => setProjectDraft(null)} count={projectsList.length} onDeleted={() => setProjectId(null)} />
    </div>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function Empty({ text }: { text: string }) {
  return (
    <div className="empty card">
      <div className="empty-icon">
        <CalendarClock size={22} />
      </div>
      <p>{text}</p>
    </div>
  )
}

function ProjectSheet({ draft, onClose, count, onDeleted }: { draft: { project?: Project } | null; onClose: () => void; count: number; onDeleted: () => void }) {
  return (
    <Sheet open={!!draft} onClose={onClose} title={draft?.project ? 'Проект' : 'Новый проект'}>
      {draft && <ProjectForm key={draft.project?.id ?? 'new'} project={draft.project} onDone={onClose} count={count} onDeleted={onDeleted} />}
    </Sheet>
  )
}

function ProjectForm({ project, onDone, count, onDeleted }: { project?: Project & { _space?: string }; onDone: () => void; count: number; onDeleted: () => void }) {
  const [name, setName] = useState(project?.name ?? '')
  const [color, setColor] = useState(project?.color ?? SLOTS[count % SLOTS.length])
  const spaces = useSpaces() ?? []
  const was = project?._space ?? ''
  const [access, setAccess] = useState(was)
  const group = spaces.find((s) => s.id === access)
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const id = project?.id ?? newId()
        void (async () => {
          await save('project', id, { name: name.trim(), color, order: project?.order ?? count }, project ? {} : { space: access })
          // Доступ поменялся — проект переезжает со всеми задачами (SPEC.md 5.9).
          if (project && access !== was) {
            await moveProject(id, access)
            toast(access ? `Проект общий с «${group?.name}»` : 'Проект теперь только ваш')
          }
        })()
        onDone()
      }}
    >
      <Field label="Название" value={name} onChange={(e) => setName(e.target.value)} placeholder="Дом, Работа, Ремонт…" autoFocus={!project} />
      <div className="field">
        <span className="field-label">Цвет</span>
        <div className="swatches" role="radiogroup" aria-label="Цвет">
          {SLOTS.map((c) => (
            <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c} className="swatch" style={{ background: slotVar(c) }} onClick={() => setColor(c)}>
              {color === c && <CircleCheck size={16} aria-hidden />}
            </button>
          ))}
        </div>
      </div>
      {(spaces.length > 0 || was) && (
        <div className="field">
          <span className="field-label">Доступ</span>
          <div className="seg" role="radiogroup" aria-label="Доступ">
            <button type="button" role="radio" aria-checked={access === ''} onClick={() => setAccess('')}>
              Только я
            </button>
            {spaces.map((s) => (
              <button type="button" key={s.id} role="radio" aria-checked={access === s.id} onClick={() => setAccess(s.id)}>
                <Users size={15} aria-hidden /> {s.name}
              </button>
            ))}
          </div>
          <small className="hint">
            {access && access !== was
              ? `Участники группы «${group?.name}» увидят проект со всеми задачами и смогут их менять.`
              : !access && was
                ? 'Проект и его задачи пропадут у остальных участников группы.'
                : access
                  ? `Проект видят и меняют все участники группы «${group?.name}».`
                  : 'Проект видите только вы.'}
          </small>
        </div>
      )}
      <button className="btn btn-primary btn-block">Сохранить</button>
      {project && (
        <button
          type="button"
          className="btn btn-ghost btn-block danger-text"
          onClick={() => {
            void removeObj(project.id)
            onDone()
            onDeleted()
            toast('Проект удалён, его задачи — во «Входящих»')
          }}
        >
          Удалить проект
        </button>
      )}
    </form>
  )
}
