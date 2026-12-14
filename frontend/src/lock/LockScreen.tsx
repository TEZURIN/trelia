// Экран блокировки поверх приложения. Под ним приложение остаётся открытым (недописанная заметка
// не теряется), но недоступно: корень помечен inert, экран непрозрачный. Появляется сразу, уходит — коротким
// растворением. С входом по лицу или отпечатку — сразу предлагает его, код — запасной путь.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LockKeyhole, ScanFace } from 'lucide-react'

import { bioCheck } from './bio'
import { type LockSettings, resetFailures, verifyPin } from './lock'
import { PinPad } from './PinPad'
import { forgotPin, unlock } from './state'

const LEAVE_MS = 180
const left = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const tries = (n: number) => (n === 1 ? 'попытка' : n < 5 ? 'попытки' : 'попыток')

export function LockScreen({ lock, email }: { lock: LockSettings; email: string }) {
  const [leaving, setLeaving] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [now, setNow] = useState(Date.now)
  const until = lock.until ?? 0
  const waiting = until > now
  const asked = useRef(false)
  const self = useRef<HTMLDivElement>(null)

  // Всё, кроме замка (приложение, открытые листы, уведомления), — недоступно для касаний, клавиатуры и чтения с экрана.
  useEffect(() => {
    const others = [...document.body.children].filter((el) => el !== self.current && !el.hasAttribute('inert')) as HTMLElement[]
    for (const el of others) el.inert = true
    return () => {
      for (const el of others) el.inert = false
    }
  }, [])

  // Обратный отсчёт паузы.
  useEffect(() => {
    if (!waiting) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [waiting])

  const open = (afterBio = false) => {
    setLeaving(true)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    setTimeout(() => unlock(afterBio), reduce ? 0 : LEAVE_MS)
  }

  const bio = async () => {
    if (!lock.bio) return
    if (await bioCheck(lock.bio.credId)) {
      await resetFailures()
      open(true)
    }
  }

  // Лицо/отпечаток — сразу при появлении экрана (и при возвращении в приложение), один раз за показ.
  useEffect(() => {
    if (!lock.bio || asked.current) return
    const go = () => {
      if (asked.current || document.visibilityState !== 'visible') return
      asked.current = true
      void bio()
    }
    go()
    document.addEventListener('visibilitychange', go)
    return () => document.removeEventListener('visibilitychange', go)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- один раз за показ экрана
  }, [])

  const check = async (pin: string) => {
    const r = await verifyPin(pin)
    if (r.ok) {
      open()
      return null
    }
    setNow(Date.now())
    if (r.wait) return 'Слишком много попыток' // код стирается, под точками — обратный отсчёт паузы
    const rest = 5 - r.failures
    return rest > 0 && rest <= 2 ? `Неверный код. Ещё ${rest} ${tries(rest)} до паузы` : 'Неверный код'
  }

  return createPortal(
    <div ref={self} className={`lock-screen ${leaving ? 'leaving' : ''}`} role="dialog" aria-modal="true" aria-label="Приложение заблокировано">
      <div className="lock-badge" aria-hidden>
        <LockKeyhole size={22} />
      </div>
      {forgot ? (
        <div className="lock-forgot">
          <h2 className="pin-title">Забыли код?</h2>
          <p className="pin-sub">Войдите паролем от аккаунта — код блокировки сбросится, данные на этом устройстве останутся. Нужен интернет.</p>
          <button className="btn btn-primary btn-block" onClick={() => void forgotPin()}>
            Войти паролем
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setForgot(false)}>
            Назад к коду
          </button>
        </div>
      ) : (
        <>
          <PinPad
            title="Введите код"
            sub={email}
            onComplete={check}
            blocked={waiting ? `Слишком много попыток. Снова — через\u00a0${left(until - now)}` : null}
            extra={
              lock.bio && (
                <button type="button" className="pin-key pin-icon" aria-label="Войти по лицу или отпечатку" onClick={() => void bio()}>
                  <ScanFace size={28} aria-hidden />
                </button>
              )
            }
          />
          <button className="link-btn lock-link" onClick={() => setForgot(true)}>
            Забыли код?
          </button>
        </>
      )}
    </div>,
    document.body,
  )
}
