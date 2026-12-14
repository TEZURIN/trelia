// «Блокировка кодом» в профиле: придумать код (дважды), вход по лицу или отпечатку, через сколько
// блокировать, сменить код, выключить. Сменить и выключить — только с текущим кодом.
import { useEffect, useState } from 'react'
import { ScanFace, Timer } from 'lucide-react'

import { toast } from '../toast'
import { bioAvailable, bioEnroll } from './bio'
import { LOCK_AFTER, type LockSettings, disableLock, enableLock, updateLock, verifyPin } from './lock'
import { PinPad } from './PinPad'

const AFTER_LABEL: Record<number, string> = { 0: 'Сразу', 60: 'Через 1 минуту', 300: 'Через 5 минут', 900: 'Через 15 минут' }

type Step = 'menu' | 'new' | 'repeat' | 'change' | 'off'

export function LockSettingsPanel({ lock, email, onDone }: { lock?: LockSettings; email: string; onDone: () => void }) {
  const [step, setStep] = useState<Step>(lock ? 'menu' : 'new')
  const [first, setFirst] = useState('')
  const [bioOk, setBioOk] = useState<boolean | null>(null)
  useEffect(() => void bioAvailable().then(setBioOk), [])

  const current = async (pin: string) => {
    const r = await verifyPin(pin)
    if (r.ok) return null
    return r.wait ? 'Слишком много попыток — подождите' : 'Неверный код'
  }

  if (step === 'new')
    return (
      <PinPad
        key="new"
        title={lock ? 'Новый код' : 'Придумайте код'}
        sub="4 цифры — для входа в приложение на этом устройстве"
        onComplete={async (pin) => {
          setFirst(pin)
          setStep('repeat')
          return null
        }}
      />
    )
  if (step === 'repeat')
    return (
      <PinPad
        key="repeat"
        title="Повторите код"
        onComplete={async (pin) => {
          if (pin !== first) {
            setStep('new')
            toast('Коды не совпали — придумайте заново', { tone: 'error' })
            return null
          }
          await enableLock(pin)
          toast(lock ? 'Код изменён' : 'Блокировка включена')
          if (lock) onDone()
          else setStep('menu')
          return null
        }}
      />
    )
  if (step === 'change' || step === 'off')
    return (
      <PinPad
        key={step}
        title="Текущий код"
        onComplete={async (pin) => {
          const err = await current(pin)
          if (err) return err
          if (step === 'change') setStep('new')
          else {
            await disableLock()
            toast('Блокировка выключена')
            onDone()
          }
          return null
        }}
      />
    )

  if (!lock) return null
  const toggleBio = async () => {
    if (lock.bio) return void updateLock({ bio: undefined })
    try {
      const credId = await bioEnroll(email)
      await updateLock({ bio: { credId } })
      toast('Вход по лицу или отпечатку включён')
    } catch {
      toast('Не получилось — устройство не подтвердило лицо или отпечаток', { tone: 'error' })
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <label className="row switch-line">
          <ScanFace size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Вход по лицу или отпечатку</div>
            <div className="sub">{bioOk === false ? 'На этом устройстве недоступно' : 'Face ID, Touch ID, отпечаток — код остаётся запасным'}</div>
          </div>
          <input type="checkbox" role="switch" aria-label="Вход по лицу или отпечатку" checked={!!lock.bio} disabled={bioOk === false && !lock.bio} onChange={() => void toggleBio()} />
        </label>
        <label className="row">
          <Timer size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Блокировать</div>
            <div className="sub">После ухода из приложения; при запуске — всегда</div>
          </div>
          <select className="inline-select" aria-label="Блокировать" value={lock.after} onChange={(e) => void updateLock({ after: Number(e.target.value) })}>
            {LOCK_AFTER.map((s) => (
              <option key={s} value={s}>
                {AFTER_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button className="btn btn-ghost btn-block" onClick={() => setStep('change')}>
        Сменить код
      </button>
      <button className="btn btn-ghost btn-block danger-text" onClick={() => setStep('off')}>
        Выключить блокировку
      </button>
      <p className="muted small">
        Код и вход по лицу — только на этом устройстве. Забыли код — на экране блокировки можно войти паролем от аккаунта.
      </p>
    </div>
  )
}
