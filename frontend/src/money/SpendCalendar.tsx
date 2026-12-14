// Календарь трат — вариант А макета docs/mockups/spend-calendar.html: тепловая карта месяца с суммой в клетке,
// итог недели справа, метки платежей «К оплате», нажатие на день — его операции ниже. Месяцы листаются стрелками
// и жестом вбок.
import { useRef, useState } from 'react'
import { CalendarClock, ChevronLeft, ChevronRight, Plus } from 'lucide-react'

import type { DuePayment } from '../tasks/lists'
import { type CalDay, type CalMonth, shortAmount } from './calendar'
import { currencyDigits, formatMoney } from './currency'
import { OpRow } from './OpsList'
import type { Account, Category, Txn } from './stats'

const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс']
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

type Props = {
  cal: CalMonth
  today: string
  main: string
  txns: Txn[]
  cats: Map<string, Category>
  accounts: Account[]
  canNext: boolean
  onShift: (n: number) => void
  onOpenTxn: (t: Txn) => void
  onAdd: (date: string) => void
}

export function SpendCalendar({ cal, today, main, txns, cats, accounts, canNext, onShift, onOpenTxn, onAdd }: Props) {
  const [picked, setPicked] = useState<string | null>(null)
  // Направление последнего листания — для короткого въезда сетки с нужной стороны.
  const [dir, setDir] = useState(0)
  const inMonth = (d: string | null) => !!d && d >= cal.from && d <= cal.to
  const sel = inMonth(picked) ? picked : inMonth(today) ? today : null
  const shift = (n: number) => {
    if (n > 0 && !canNext) return
    setDir(n)
    onShift(n)
  }

  const swipe = useRef<{ x: number; y: number; id: number } | null>(null)
  const label = (d: CalDay) =>
    `${dayName(d.date)}${d.date === today ? ', сегодня' : ''}: ` +
    (d.future
      ? d.payments.length
        ? `к оплате ${formatMoney(d.payments.reduce((n, p) => n + p.amount, 0), main)}`
        : 'впереди'
      : d.spent
        ? formatMoney(d.spent, main)
        : d.before
          ? 'записей нет'
          : 'без трат') +
    (!d.future && d.payments.length ? `, платёж ${formatMoney(d.payments.reduce((n, p) => n + p.amount, 0), main)}` : '')

  const day = sel ? cal.weeks.flatMap((w) => w.days).find((d) => d?.date === sel) : null

  return (
    <div className="cal">
      <div className="cal-head">
        <h3>{cal.label}</h3>
        <div className="cal-arrows">
          <button className="icon-btn icon-btn-sm" aria-label="Предыдущий месяц" onClick={() => shift(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button className="icon-btn icon-btn-sm" aria-label="Следующий месяц" disabled={!canNext} onClick={() => shift(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      <div className="cal-stats">
        <div className="stat">
          <div className="k">Потрачено</div>
          <div className="v num">{formatMoney(cal.spent, main)}</div>
        </div>
        <div className="stat">
          <div className="k">В среднем в день</div>
          <div className="v num">{formatMoney(Math.round(cal.perDay / 10 ** currencyDigits(main)) * 10 ** currencyDigits(main), main)}</div>
        </div>
        <div className="stat">
          <div className="k">Дней без трат</div>
          <div className="v num">
            {cal.zeroOf ? (
              <>
                {cal.zeroDays} <small>из {cal.zeroOf}</small>
              </>
            ) : (
              '—'
            )}
          </div>
        </div>
      </div>

      <div
        className="cal-swipe"
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse') swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
        }}
        onPointerUp={(e) => {
          const s = swipe.current
          swipe.current = null
          if (!s || s.id !== e.pointerId) return
          const dx = e.clientX - s.x
          if (Math.abs(dx) > 56 && Math.abs(e.clientY - s.y) < Math.abs(dx) / 2) shift(dx < 0 ? 1 : -1)
        }}
        onPointerCancel={() => (swipe.current = null)}
      >
        <div className="cal-wd" aria-hidden>
          {WD.map((w) => (
            <span key={w}>{w}</span>
          ))}
          <span>неделя</span>
        </div>
        <div key={cal.from} className="cal-grid" data-dir={dir > 0 ? 'next' : dir < 0 ? 'prev' : undefined} role="group" aria-label={`Траты по дням, ${cal.label}`}>
          {cal.weeks.map((w, i) => (
            <div key={i} className="cal-week">
              {w.days.map((d, j) =>
                d ? (
                  <button
                    key={d.date}
                    className={`cal-day ${d.future ? 'future' : d.spent ? `l${d.level}` : d.before ? 'before' : 'zero'}${d.date === today ? ' today' : ''}`}
                    aria-pressed={d.date === sel}
                    aria-label={label(d)}
                    title={label(d)}
                    onClick={() => setPicked(d.date)}
                  >
                    <span className="d">{d.day}</span>
                    <span className="a num">{d.future || d.before ? '' : d.spent ? shortAmount(d.spent, main) : '0'}</span>
                    {d.payments.length > 0 && <span className="pay" aria-hidden />}
                  </button>
                ) : (
                  <span key={`e${j}`} className="cal-day empty" aria-hidden />
                ),
              )}
              <span className="cal-wsum num" aria-label={w.spent ? `За неделю ${formatMoney(w.spent, main)}` : undefined}>
                {w.spent ? shortAmount(w.spent, main) : ''}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="cal-legend" aria-hidden>
        <span>меньше</span>
        <span className="sw">
          {[1, 2, 3, 4, 5].map((l) => (
            <i key={l} className={`l${l}`} />
          ))}
        </span>
        <span>больше</span>
        <span className="grow" />
        <span className="pay-k">
          <i /> платёж
        </span>
      </div>

      <DayBox day={day ?? null} today={today} main={main} txns={txns} cats={cats} accounts={accounts} onOpenTxn={onOpenTxn} onAdd={onAdd} />
    </div>
  )
}

function DayBox({ day, today, main, txns, cats, accounts, onOpenTxn, onAdd }: { day: CalDay | null } & Pick<Props, 'today' | 'main' | 'txns' | 'cats' | 'accounts' | 'onOpenTxn' | 'onAdd'>) {
  if (!day) return <div className="card cal-daybox cal-hint">Нажмите на день — здесь будут его траты и платежи.</div>
  const ops = txns.filter((t) => t.date === day.date && t.kind !== 'transfer').sort((a, b) => (a.kind === b.kind ? b.id.localeCompare(a.id) : a.kind === 'expense' ? -1 : 1))
  const pays: DuePayment[] = day.payments
  return (
    <section className="card cal-daybox" aria-label={`День: ${dayName(day.date)}`}>
      <h4>
        <span>
          {dayName(day.date)}
          {day.date === today ? ', сегодня' : ''}
        </span>
        {!day.future && day.spent > 0 && <span className="num">{formatMoney(day.spent, main)}</span>}
      </h4>
      {ops.map((t) => (
        <OpRow key={t.id} t={t} cats={cats} accounts={accounts} onOpen={onOpenTxn} />
      ))}
      {pays.map((p) => (
        <div key={`${p.task.id}:${p.date}`} className="row cal-pay">
          <span className="cat-ico sm cal-pay-ico">
            <CalendarClock size={18} aria-hidden />
          </span>
          <div className="grow">
            <div className="ellipsis">{p.task.title}</div>
            <div className="sub">{p.date < today ? 'не оплачено' : 'к оплате'}</div>
          </div>
          <span className="num strong">{formatMoney(p.task.amount!, p.task.currency ?? main)}</span>
        </div>
      ))}
      {!ops.length && !pays.length && <p className="cal-hint">{day.future ? 'Платежей нет.' : day.before ? 'Записей за этот день нет.' : 'День без трат.'}</p>}
      {!day.future && (
        <button className="link-btn cal-add" onClick={() => onAdd(day.date)}>
          <Plus size={16} aria-hidden /> Записать расход {day.date === today ? 'за сегодня' : `за ${dayName(day.date)}`}
        </button>
      )}
    </section>
  )
}
