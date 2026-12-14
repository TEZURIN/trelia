// Карточка «Первые шаги» на «Сегодня» (вариант 1Б). Шаг открывает нужное окно с примером — человек делает
// настоящую запись, шаг отмечается сам (steps.ts). Все пройдены — поздравление и «Убрать»; «Скрыть» — в любой момент.
// Вернуть — «Справка» → «Вернуть „Первые шаги“».
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronRight, PartyPopper } from 'lucide-react'

import type { QuickAddStart } from '../components/QuickAddSheet'
import { errorText } from '../api'
import { type Note, ensureDaily } from '../notes/model'
import { type PushState, enablePush, pushState } from '../reminders/push'
import { useObjects } from '../store'
import type { Txn } from '../money/stats'
import type { Task } from '../tasks/lists'
import { toast } from '../toast'
import { saveGuide, useGuideSettings } from './settings'
import { type StepId, firstSteps } from './steps'

export function FirstSteps({ today, openQuickAdd }: { today: string; openQuickAdd: (s?: QuickAddStart) => void }) {
  const navigate = useNavigate()
  const settings = useGuideSettings()
  const txns = useObjects<Txn>('txn')
  const tasks = useObjects<Task>('task')
  const notes = useObjects<Note>('note')
  const [push, setPush] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void pushState().then(setPush)
  }, [])

  const loaded = !!settings && !!txns && !!tasks && !!notes && push !== null
  const steps = loaded ? firstSteps({ txns, tasks, notes, reminders: !!settings.reminders, push }) : []
  const left = steps.filter((s) => !s.done).length
  const finished = loaded && left === 0

  // Всё уже было сделано до появления карточки (давний пользователь) — поздравлять не за что, карточки нет.
  // Ничего не сохраняем: при запуске синхронизация может быть ещё не готова, а вычислить это и так дёшево.
  const [sawUnfinished, setSawUnfinished] = useState(false)
  if (loaded && left > 0 && !sawUnfinished) setSawUnfinished(true)
  const closed = !settings || !!settings.first_steps

  if (!loaded || closed || (finished && !sawUnfinished)) return null

  const run = async (id: StepId) => {
    if (id === 'expense') openQuickAdd({ text: 'кофе 250', select: true })
    else if (id === 'task') openQuickAdd({ text: 'завтра в 9 позвонить маме', select: true })
    else if (id === 'note') navigate(`/notes/${await ensureDaily(today)}`)
    else if (id === 'reminders') {
      if (push === 'ios-install') return toast('На iPhone: «Поделиться» → «На экран „Домой“», откройте приложение оттуда и включите здесь')
      if (push === 'denied') return toast('Уведомления запрещены — разрешите их для сайта в настройках браузера', { tone: 'error' })
      if (busy) return
      setBusy(true)
      try {
        const next = await enablePush()
        setPush(next)
        if (next === 'on') toast('Напоминания включены')
        else if (next === 'denied') toast('Браузер запретил уведомления', { tone: 'error' })
      } catch (e) {
        toast(`Не получилось: ${errorText(e)}`, { tone: 'error' })
      } finally {
        setBusy(false)
      }
    }
  }

  if (finished) {
    return (
      <div className="card first-steps first-steps-done">
        <span className="fs-party" aria-hidden>
          <PartyPopper size={26} />
        </span>
        <h3>Вы освоились!</h3>
        <p>Если что-то забудется — «?» в шапке любого раздела.</p>
        <button className="btn btn-soft" onClick={() => void saveGuide({ first_steps: 'done' })}>
          Убрать карточку
        </button>
      </div>
    )
  }

  const doneCount = steps.length - left
  return (
    <section className="card first-steps" aria-label="Первые шаги">
      <div className="fs-head">
        <h3>Первые шаги</h3>
        <button
          className="link-btn small"
          onClick={() => {
            void saveGuide({ first_steps: 'hidden' })
            toast('Карточка скрыта — вернуть можно в «Справке»', { action: { label: 'Отменить', onClick: () => void saveGuide({ first_steps: null }) } })
          }}
        >
          Скрыть
        </button>
      </div>
      <div className="fs-bar" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} aria-label={`Сделано ${doneCount} из ${steps.length}`}>
        <i style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <div className="sub fs-count">
        {doneCount} из {steps.length} · {left === 1 ? 'остался последний' : 'пара минут'}
      </div>
      {steps.map((s) =>
        s.done ? (
          <div key={s.id} className="fs-step done">
            <span className="fs-check" aria-hidden>
              <Check size={14} strokeWidth={3} />
            </span>
            <span className="grow">
              <span className="fs-title">{s.title}</span>
              <span className="visually-hidden"> — сделано</span>
            </span>
          </div>
        ) : (
          <button key={s.id} className="fs-step" onClick={() => void run(s.id)} aria-busy={s.id === 'reminders' && busy}>
            <span className="fs-check" aria-hidden />
            <span className="grow">
              <span className="fs-title">{s.title}</span>
              <span className="sub">{s.hint}</span>
            </span>
            <ChevronRight size={18} className="faint" aria-hidden />
          </button>
        ),
      )}
    </section>
  )
}
