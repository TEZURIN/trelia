// «К оплате в …» — все платежи месяца из карточки в «Деньгах»: дата, название, сумма в своей валюте (и ≈ в основной),
// «Оплачено» у ближайшего срока каждого платежа (пишет расход, как галочка в задачах), нажатие — открыть задачу.
import { useState } from 'react'
import { Check } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { completeTask } from '../tasks/actions'
import { dueLabel } from '../tasks/format'
import type { DuePayment, Task } from '../tasks/lists'
import { TaskSheet } from '../tasks/TaskSheet'
import { formatMoney } from './currency'

export function PaymentsSheet({ open, onClose, title, list, total, main, today }: { open: boolean; onClose: () => void; title: string; list: DuePayment[]; total: number; main: string; today: string }) {
  const [task, setTask] = useState<Task | null>(null)
  const first = new Set<string>()
  return (
    <>
      <Sheet open={open} onClose={onClose} title={title}>
        <div className="stack">
          <div className="pay-total">
            <span className="k">Всего</span>
            <span className="num strong">{formatMoney(total, main)}</span>
          </div>
          <ul className="card pay-list" aria-label="Платежи">
            {list.map((p) => {
              const cur = p.task.currency ?? main
              const nearest = !first.has(p.task.id)
              first.add(p.task.id)
              return (
                <li key={`${p.task.id}:${p.date}`} className="row pay-row">
                  <button className="pay-main" onClick={() => setTask(p.task)} aria-label={`${p.task.title}, ${dueLabel(p.date, today)}. Открыть задачу`}>
                    <span className={`due-date num${p.date < today ? ' late' : ''}`}>{dueLabel(p.date, today)}</span>
                    <span className="grow ellipsis">{p.task.title}</span>
                    <span className="pay-sum">
                      <span className="num">{formatMoney(p.task.amount!, cur)}</span>
                      {cur !== main && <span className="num faint small">≈ {formatMoney(p.amount, main)}</span>}
                    </span>
                  </button>
                  {nearest ? (
                    <button className="icon-btn icon-btn-sm" aria-label={`Оплачено: ${p.task.title}`} onClick={() => void completeTask(p.task)}>
                      <Check size={18} />
                    </button>
                  ) : (
                    <span className="pay-gap" aria-hidden />
                  )}
                </li>
              )
            })}
          </ul>
          <p className="sub faint">«Оплачено» записывает расход и переносит повторяющийся платёж на следующий срок. Платёж в другой валюте спишется по курсу дня.</p>
        </div>
      </Sheet>
      <TaskSheet draft={task ? { task } : null} onClose={() => setTask(null)} />
    </>
  )
}
