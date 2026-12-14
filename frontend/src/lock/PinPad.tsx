// Ввод кода из 4 цифр: точки и цифровая клавиатура (и цифры с клавиатуры компьютера).
// onComplete отвечает текстом ошибки — точки вздрагивают, код стирается; null — код принят.
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Delete } from 'lucide-react'

import { PIN_LENGTH } from './lock'

type Props = {
  title: string
  sub?: ReactNode
  onComplete: (pin: string) => Promise<string | null>
  /** Клавиатура выключена (пауза после ошибок) — с пояснением. */
  blocked?: string | null
  /** Кнопка слева от нуля (вход по лицу или отпечатку). */
  extra?: ReactNode
}

export function PinPad({ title, sub, onComplete, blocked, extra }: Props) {
  const [pin, setPinState] = useState('')
  // Текущий код — и в ref: нажатия быстрее перерисовки, а отправка не должна жить в функции-обновителе.
  const pinRef = useRef('')
  const setPin = (v: string) => {
    pinRef.current = v
    setPinState(v)
  }
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dots = useRef<HTMLDivElement>(null)
  const off = busy || !!blocked

  const submit = async (code: string) => {
    setBusy(true)
    const err = await onComplete(code).catch(() => 'Не получилось — попробуйте ещё раз')
    setBusy(false)
    if (err === null) return
    setError(err)
    setPin('')
    navigator.vibrate?.(60)
    const el = dots.current
    if (el) {
      // Перезапуск анимации: снять класс, дождаться пересчёта, вернуть.
      el.classList.remove('shake')
      void el.offsetWidth
      el.classList.add('shake')
    }
  }

  const press = (d: string) => {
    if (off) return
    setError(null)
    const p = pinRef.current
    if (p.length >= PIN_LENGTH) return
    const next = p + d
    setPin(next)
    if (next.length === PIN_LENGTH) void submit(next)
  }
  const back = () => !off && setPin(pinRef.current.slice(0, -1))

  const pressRef = useRef(press)
  const backRef = useRef(back)
  useEffect(() => {
    pressRef.current = press
    backRef.current = back
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (/^\d$/.test(e.key)) pressRef.current(e.key)
      else if (e.key === 'Backspace') backRef.current()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="pin">
      <h2 className="pin-title">{title}</h2>
      {sub && <div className="pin-sub">{sub}</div>}
      <div ref={dots} className="pin-dots" role="img" aria-label={`Введено ${pin.length} из ${PIN_LENGTH}`} onAnimationEnd={() => dots.current?.classList.remove('shake')}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <i key={i} className={i < pin.length ? 'on' : ''} />
        ))}
      </div>
      <p className={`pin-msg ${error ? 'err' : ''}`} role="status" aria-live="polite">
        {blocked ?? error ?? ' '}
      </p>
      <div className="pin-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="pin-key" disabled={off} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <span className="pin-slot">{extra}</span>
        <button type="button" className="pin-key" disabled={off} onClick={() => press('0')}>
          0
        </button>
        <span className="pin-slot">
          {pin.length > 0 && (
            <button type="button" className="pin-key pin-icon" aria-label="Стереть" disabled={off} onClick={back}>
              <Delete size={24} aria-hidden />
            </button>
          )}
        </span>
      </div>
    </div>
  )
}
