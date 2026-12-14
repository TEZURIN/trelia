// Список операций по дням («Деньги» → «Операции») и строка операции — она же в дне календаря трат.
import { ArrowLeftRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { CategoryIcon } from './CategoryIcon'
import { formatMoney } from './currency'
import { slotVar } from './palette'
import { type Account, type Category, type Txn, todayIso } from './stats'

const FIRST = 150
const STEP = 300

/**
 * Длинный список (год — тысячи операций) рисуется частями: сначала FIRST, дальше по STEP, когда низ списка
 * подходит к экрану (QA 2026-12-05, №8: 2388 строк разом — 3,4 с). Кнопка «Показать ещё» — если наблюдатель не сработал.
 */
/** who — в группе: кто добавил операцию (id → короткое имя; свои не подписываются). */
export function OpsList({ txns, cats, accounts, onOpen, who }: { txns: Txn[]; cats: Map<string, Category>; accounts: Account[]; onOpen: (t: Txn) => void; who?: Map<string, string> }) {
  const [limit, setLimit] = useState(FIRST)
  const more = useRef<HTMLDivElement>(null)
  const shown = txns.length > limit ? txns.slice(0, limit) : txns
  const rest = txns.length - shown.length
  useEffect(() => {
    const el = more.current
    if (!el || !rest || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setLimit((n) => n + STEP), { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [rest, limit])
  const byDay = new Map<string, Txn[]>()
  for (const t of shown) {
    const list = byDay.get(t.date)
    if (list) list.push(t)
    else byDay.set(t.date, [t])
  }
  const today = todayIso()
  return (
    <div className="ops">
      {[...byDay].map(([day, list]) => (
        <section key={day}>
          <h3 className="sec-title">{day === today ? 'Сегодня' : new Date(`${day}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })}</h3>
          <div className="card">
            {list.map((t) => (
              <OpRow key={t.id} t={t} cats={cats} accounts={accounts} onOpen={onOpen} who={who} />
            ))}
          </div>
        </section>
      ))}
      {rest > 0 && (
        <div ref={more} className="center pad-top">
          <button className="link-btn" onClick={() => setLimit((n) => n + STEP)}>
            Показать ещё ({rest})
          </button>
        </div>
      )}
    </div>
  )
}

export function OpRow({ t, cats, accounts, onOpen, who }: { t: Txn; cats: Map<string, Category>; accounts: Account[]; onOpen: (t: Txn) => void; who?: Map<string, string> }) {
  // Счёт другого участника (перевод с его личного на общий) нам не виден.
  const accName = (id?: string) => accounts.find((a) => a.id === id)?.name ?? (id ? 'личный счёт' : '')
  const by = t.by ? who?.get(t.by) : undefined
  const c = t.category_id ? cats.get(t.category_id) : undefined
  const transfer = t.kind === 'transfer'
  return (
    <button className="row" onClick={() => onOpen(t)}>
      <span className="cat-ico sm" style={{ background: transfer ? 'var(--c-gray)' : slotVar(c?.color ?? 'gray') }}>
        {transfer ? <ArrowLeftRight size={18} aria-hidden /> : <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={18} />}
      </span>
      <div className="grow">
        <div className="ellipsis">{transfer ? 'Перевод' : (c?.name ?? 'Без категории')}</div>
        <div className="sub ellipsis">{transfer ? `${accName(t.account_id)} → ${accName(t.to_account_id)}` : [t.comment, accName(t.account_id), by].filter(Boolean).join(' · ')}</div>
      </div>
      <span className={`num strong amt-${t.kind}`}>
        {t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : ''}
        {formatMoney(t.amount, t.currency)}
      </span>
    </button>
  )
}
