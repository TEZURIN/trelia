// Уведомления: входят и уходят снизу, живут 5 с, таймер стоит, пока вкладка скрыта (Sonner).
// Переходы, а не keyframes: при быстром добавлении анимация перенацеливается, а не начинается заново.
import { createPortal } from 'react-dom'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

import { type ToastItem, setToastListener } from '../toast'

const LIFETIME = 5000
const EXIT_MS = 200
const MAX = 3

type Shown = ToastItem & { leaving?: boolean }

export function ToastHost() {
  const [items, setItems] = useState<Shown[]>([])

  useEffect(() => {
    setToastListener((t) => setItems((list) => [...list, t].slice(-MAX)))
    return () => setToastListener(null)
  }, [])

  const dismiss = (id: number) => {
    setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)))
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), EXIT_MS)
  }

  // Прямо в body: открытый лист делает остальное inert, а «Отменить» в уведомлении должно нажиматься.
  return createPortal(
    <section className="toasts" aria-live="polite" aria-label="Уведомления">
      {items.map((t) => (
        <Toast key={t.id} item={t} onDone={() => dismiss(t.id)} />
      ))}
    </section>,
    document.body,
  )
}

function Toast({ item, onDone }: { item: Shown; onDone: () => void }) {
  const left = useRef(LIFETIME)
  const done = useEffectEvent(() => onDone())

  useEffect(() => {
    let started = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const run = () => {
      started = Date.now()
      timer = setTimeout(() => done(), left.current)
    }
    const pause = () => {
      clearTimeout(timer)
      left.current -= Date.now() - started
    }
    const onVisibility = () => (document.hidden ? pause() : run())
    if (!document.hidden) run()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return (
    <div className={`toast${item.tone === 'error' ? ' toast-error' : ''}`} data-leaving={item.leaving || undefined} role="status">
      <span className="grow">{item.text}</span>
      {item.action && (
        <button
          className="toast-action"
          onClick={() => {
            item.action!.onClick()
            onDone()
          }}
        >
          {item.action.label}
        </button>
      )}
    </div>
  )
}
