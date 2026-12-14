// Расходы по категориям — высокая сегментированная полоса (вариант Б, выбран 2026-12-02 вместо кольца).
// Правила скилла dataviz, «tall segmented bar»:
//   — не больше 6 частей, хвост — «Остальное» (серый); части в порядке слотов палитры, цвет закреплён за категорией;
//   — высота 28 px, у каждой части скругление 4 px, между частями 2 px фона;
//   — доля печатается внутри части у левого края, белым или почти-чёрным (у кого контраст с заливкой выше);
//     не помещается — не печатается (сумма есть в списке ниже);
//   — легенда с названиями в порядке частей; касание части или названия — её название, сумма и доля над полосой.
import { useEffect, useRef, useState } from 'react'

import { formatMoney } from './currency'
import { slotIndex, slotVar } from './palette'
import { type Slice, foldSlices } from './slices'

const GAP = 2
const label = (share: number) => `${Math.round(share * 100)}%`
/** Ширина подписи доли: цифры 12 px жирным ≈ 7.5 px на знак, плюс отступы. */
const labelWidth = (text: string) => text.length * 7.5 + 12

export function SegBar({
  slices,
  currency,
  active,
  onActive,
  sub,
}: {
  slices: Slice[]
  currency: string
  active: string | null
  onActive: (id: string | null) => void
  sub?: React.ReactNode
}) {
  const shown = foldSlices(slices).sort((a, b) => slotIndex(a.color) - slotIndex(b.color) || b.sum - a.sum)
  const total = shown.reduce((n, s) => n + s.sum, 0)
  // Наведение мышью только показывает часть, касание или щелчок — закрепляет выбор.
  const [hover, setHover] = useState<string | null>(null)
  const sel = shown.find((s) => s.id === (hover ?? active))
  // Выбрана категория, которая ушла в «Остальное», — полоса не приглушается.
  const on = sel ? sel.id : null
  const bar = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const room = width - GAP * (shown.length - 1)
  const toggle = (id: string) => {
    setHover(null)
    onActive(active === id ? null : id)
  }

  return (
    <div className="segbar" onPointerLeave={() => setHover(null)}>
      <div className="segbar-head" aria-live="polite">
        {sel ? (
          <>
            <div className="k">
              {sel.name} · <span className="num">{label(sel.sum / total)}</span>
            </div>
            <div className="v num">{formatMoney(sel.sum, currency)}</div>
          </>
        ) : (
          <>
            <div className="k">Расходы{sub}</div>
            <div className="v num">{formatMoney(total, currency)}</div>
          </>
        )}
      </div>
      <div className="segbar-bar" ref={bar} role="group" aria-label="Расходы по категориям">
        {shown.map((s) => {
          const share = s.sum / total
          const text = label(share)
          const fits = width > 0 && share * room >= labelWidth(text)
          return (
            <button
              key={s.id}
              className="segbar-part"
              data-dim={on && on !== s.id ? '' : undefined}
              style={{ flexGrow: s.sum, background: slotVar(s.color), color: `var(--i-${s.color})` }}
              aria-label={`${s.name}: ${formatMoney(s.sum, currency)}, ${text}`}
              aria-pressed={active === s.id}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(s.id)}
              onClick={() => toggle(s.id)}
            >
              {fits && <span className="num">{text}</span>}
            </button>
          )
        })}
      </div>
      <div className="segbar-legend">
        {shown.map((s) => (
          <button key={s.id} data-dim={on && on !== s.id ? '' : undefined} aria-pressed={active === s.id} onClick={() => toggle(s.id)}>
            <i style={{ background: slotVar(s.color) }} aria-hidden />
            {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}
