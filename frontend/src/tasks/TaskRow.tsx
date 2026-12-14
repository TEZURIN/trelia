// Строка задачи (макеты 1 и 3): кружок с цветом приоритета, название, срок, повтор, сумма, проект, теги.
// Отметка — мгновенная, без анимации: её делают десятки раз в день.
import type { ReactNode } from 'react'
import { Check, FileText, Repeat } from 'lucide-react'

import { formatMoney } from '../money/currency'
import { todayIso } from '../money/stats'
import type { Project, Task } from './lists'
import { describeRecurrence } from './recur'
import { dueLabel } from './format'
import { completeTask, reopenTask } from './actions'

export function TaskRow({
  task,
  projects,
  subtasks = 0,
  showDue = true,
  onOpen,
  title,
  excerpt,
}: {
  task: Task
  projects: Map<string, Project>
  subtasks?: number
  showDue?: boolean
  onOpen: (t: Task) => void
  /** Название с подсветкой (поиск). */
  title?: ReactNode
  /** Отрывок описания под названием (поиск). */
  excerpt?: ReactNode
}) {
  const today = todayIso()
  const done = !!task.done_at
  const late = !done && !!task.due_date && task.due_date < today
  const project = task.project_id ? projects.get(task.project_id) : undefined
  return (
    <div className={`task-row${done ? ' done' : ''}`}>
      <button
        className={`check p${task.priority}`}
        aria-label={done ? `Вернуть: ${task.title}` : `Выполнить: ${task.title}`}
        aria-pressed={done}
        onClick={() => void (done ? reopenTask(task) : completeTask(task))}
      >
        <Check size={14} strokeWidth={3} aria-hidden />
      </button>
      <button className="task-body" onClick={() => onOpen(task)}>
        <span className="t">{title ?? task.title}</span>
        {excerpt && <span className="x">{excerpt}</span>}
        <span className="m">
          {showDue && task.due_date && <span className={late ? 'late' : undefined}>{dueLabel(task.due_date, today)}</span>}
          {task.due_time && <span>{task.due_time}</span>}
          {task.amount ? <span className={`money-chip num${task.pay_kind === 'income' ? ' amount-income' : ''}`}>{(task.pay_kind === 'income' ? '+' : '') + formatMoney(task.amount, task.currency ?? 'RUB')}</span> : null}
          {task.recurrence && (
            <span>
              <Repeat size={12} aria-hidden /> {describeRecurrence(task.recurrence)}
            </span>
          )}
          {task.amount && task.end?.mode === 'count' ? <span>платёж {Math.min((task.paid ?? 0) + 1, task.end.count)} из {task.end.count}</span> : null}
          {task.note_md && <FileText size={12} aria-label="Есть описание" />}
          {subtasks > 0 && <span>{subtasks} подзадач{subtasks === 1 ? 'а' : subtasks < 5 ? 'и' : ''}</span>}
          {project && <span>{project.name}</span>}
          {task.tags?.map((t) => (
            <span key={t} className="tag">
              #{t}
            </span>
          ))}
        </span>
      </button>
    </div>
  )
}
