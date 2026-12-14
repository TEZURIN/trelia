// Лист снизу. Открытие 360 мс по кривой iOS-шторки; закрытие — смахиванием вниз: по расстоянию
// или по скорости (быстрый жест закрывает и с коротким ходом). Вверх лист тянется с сопротивлением.
// Во время жеста transform пишется напрямую; после отпускания CSS-переход продолжает с текущего места.
import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const CLOSE_MS = 280
const VELOCITY_CLOSE = 0.11 // px/мс
const DISTANCE_CLOSE = 0.3 // доля высоты

function rubberband(over: number, size: number, c = 0.55) {
  return (over * size * c) / (size + c * Math.abs(over))
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  // rendered — лист в DOM (включая время закрытия), entered — прошёл первый кадр и можно выезжать.
  const [rendered, setRendered] = useState(open)
  const [entered, setEntered] = useState(false)
  if (open && !rendered) setRendered(true)
  const shown = open && entered
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const closeFromEffect = useEffectEvent(() => onClose())

  useEffect(() => {
    if (open) {
      // Кадр с начальным положением, затем переход — лист выезжает, а не появляется.
      let r = requestAnimationFrame(() => (r = requestAnimationFrame(() => setEntered(true))))
      return () => cancelAnimationFrame(r)
    }
    const t = setTimeout(() => {
      setEntered(false)
      setRendered(false)
    }, CLOSE_MS)
    return () => clearTimeout(t)
  }, [open])

  // Пока лист открыт, остальное недоступно (inert): Tab и экранный диктор не уходят под лист (QA 2026-12-05, №10).
  // Фокус — в лист, после закрытия — туда, откуда открыли.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open || !rendered) return
    const self = root.current
    const others = [...document.body.children].filter((el) => el !== self && !el.hasAttribute('inert') && !el.classList.contains('toasts')) as HTMLElement[]
    for (const el of others) el.inert = true
    const back = document.activeElement as HTMLElement | null
    const t = setTimeout(() => {
      if (panel.current && !panel.current.contains(document.activeElement)) panel.current.focus({ preventScroll: true })
    }, 60)
    return () => {
      clearTimeout(t)
      for (const el of others) el.inert = false
      if (back?.isConnected && !back.closest('[inert]')) back.focus({ preventScroll: true })
    }
  }, [open, rendered])

  const onTab = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !panel.current) return
    const list = [...panel.current.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')].filter(
      (el) => !el.hasAttribute('disabled') && !el.hidden && el.getClientRects().length > 0,
    )
    if (!list.length) return
    const first = list[0]
    const last = list[list.length - 1]
    const at = document.activeElement
    if (e.shiftKey && (at === first || at === panel.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && at === last) {
      e.preventDefault()
      first.focus()
    }
  }

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeFromEffect()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // Перетаскивание за шапку.
  const drag = useRef<{ id: number; y0: number; t0: number; last: { y: number; t: number }[] } | null>(null)
  const onPointerDown = (e: React.PointerEvent) => {
    if (drag.current || (e.target as HTMLElement).closest('button')) return // второй палец и кнопки — мимо
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, y0: e.clientY, t0: e.timeStamp, last: [{ y: e.clientY, t: e.timeStamp }] }
    panel.current!.style.transition = 'none'
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dy = e.clientY - d.y0
    d.last = [...d.last.slice(-4), { y: e.clientY, t: e.timeStamp }]
    const h = panel.current!.offsetHeight
    const y = dy < 0 ? rubberband(dy, h) : dy
    panel.current!.style.transform = `translateY(${y}px)`
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    const el = panel.current!
    el.style.transition = ''
    el.style.transform = ''
    const dy = e.clientY - d.y0
    const first = d.last[0]
    const v = (e.clientY - first.y) / Math.max(1, e.timeStamp - first.t)
    if (dy > 0 && (dy > el.offsetHeight * DISTANCE_CLOSE || v > VELOCITY_CLOSE)) onClose()
  }

  if (!rendered) return null
  return createPortal(
    <div ref={root} className="sheet-root" data-shown={shown || undefined}>
      <div className="sheet-scrim" onClick={() => onClose()} />
      <div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onTab}>
        <div className="sheet-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="sheet-grip" aria-hidden />
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" aria-label="Закрыть" onClick={() => onClose()}>
            <X size={18} />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}
