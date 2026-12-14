// Вход, регистрация, код 2FA и восстановление по ключу — один экран с шагами.
// Ключи выводятся из пароля на устройстве (≈1 с), поэтому у кнопки есть состояние «Проверяем…».
import { type FormEvent, useState } from 'react'
import { ArrowLeft, ShieldCheck } from 'lucide-react'

import { MIN_PASSWORD, type MfaStep, type RecoverStep, login, loginSecondFactor, recoverFinish, recoverStart, register } from '../account'
import { errorText } from '../api'
import { brand } from '../brand'
import type { Session } from '../db'
import { Field, PasswordField, Spinner } from '../components/fields'
import { pendingInvite } from '../spaces/actions'

type Step = 'login' | 'register' | 'mfa' | 'recover' | 'recover-new'

export function AuthScreen({ expired }: { expired?: Session }) {
  const [step, setStep] = useState<Step>('login')
  const [email, setEmail] = useState(expired?.email ?? '')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [code, setCode] = useState('')
  const [useBackup, setUseBackup] = useState(false)
  const [mfa, setMfa] = useState<MfaStep | null>(null)
  const [rec, setRec] = useState<RecoverStep | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [invited] = useState(() => pendingInvite() !== null)

  const go = (s: Step) => {
    setError('')
    setPassword('')
    setPassword2('')
    setCode('')
    setStep(s)
  }

  const run = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const checkNewPassword = () => {
    if (password.length < MIN_PASSWORD) throw new Error(`Пароль — не короче ${MIN_PASSWORD} символов.`)
    if (password !== password2) throw new Error('Пароли не совпадают.')
  }

  const onLogin = run(async () => {
    const next = await login(email, password)
    if (next) {
      setMfa(next)
      go('mfa')
    }
  })
  const onRegister = run(async () => {
    checkNewPassword()
    await register(email, password)
  })
  const onMfa = run(async () => {
    await loginSecondFactor(mfa!, code)
  })
  const onRecover = run(async () => {
    setRec(await recoverStart(email, code))
    go('recover-new')
  })
  const onRecoverNew = run(async () => {
    checkNewPassword()
    await recoverFinish(rec!, password)
  })

  const submit = (label: string, busyLabel: string) => (
    <button className="btn btn-primary btn-block" disabled={busy}>
      {busy ? (
        <>
          <Spinner /> {busyLabel}
        </>
      ) : (
        label
      )}
    </button>
  )

  return (
    <div className="auth">
      <div className="auth-brand">
        <img src="/favicon.svg" alt="" width={56} height={56} />
        <h1>{brand.name}</h1>
        <p>{brand.tagline}</p>
      </div>

      <div className="auth-card card">
        {(step === 'login' || step === 'register') && (
          <div className="seg" role="tablist" aria-label="Вход или регистрация">
            <button role="tab" aria-selected={step === 'login'} onClick={() => go('login')}>
              Вход
            </button>
            <button role="tab" aria-selected={step === 'register'} onClick={() => go('register')}>
              Регистрация
            </button>
          </div>
        )}
        {(step === 'mfa' || step === 'recover' || step === 'recover-new') && (
          <button className="link-btn back" onClick={() => go('login')}>
            <ArrowLeft size={18} aria-hidden /> Ко входу
          </button>
        )}

        {invited && (step === 'login' || step === 'register') && (
          <p className="note">Вас пригласили в группу. Войдите или зарегистрируйтесь — и останется нажать «Присоединиться».</p>
        )}
        {expired && step === 'login' && <p className="note">Сессия на этом устройстве завершена — войдите снова. Данные на месте.</p>}

        {step === 'login' && (
          <form onSubmit={onLogin} className="stack">
            <Field label="Почта" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <PasswordField label="Пароль" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            {error && <p className="form-error">{error}</p>}
            {submit('Войти', 'Проверяем пароль…')}
            <button type="button" className="link-btn" onClick={() => go('recover')}>
              Забыли пароль?
            </button>
          </form>
        )}

        {step === 'register' && (
          <form onSubmit={onRegister} className="stack">
            <Field label="Почта" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <PasswordField
              label="Пароль"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint={`Не короче ${MIN_PASSWORD} символов.`}
            />
            <PasswordField label="Пароль ещё раз" autoComplete="new-password" required value={password2} onChange={(e) => setPassword2(e.target.value)} />
            <div className="e2e-note">
              <ShieldCheck size={20} aria-hidden />
              <p>Записи шифруются на устройстве, и пароля не знаем даже мы. Сбросить его нельзя — после регистрации покажем ключ восстановления.</p>
            </div>
            {error && <p className="form-error">{error}</p>}
            {submit('Создать аккаунт', 'Создаём ключи…')}
          </form>
        )}

        {step === 'mfa' && (
          <form onSubmit={onMfa} className="stack">
            <h2>Код подтверждения</h2>
            {useBackup ? (
              <Field label="Резервный код" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="xxxxx-xxxxx" required value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
            ) : (
              <Field
                label="6 цифр из приложения-аутентификатора"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]*"
                maxLength={7}
                required
                className="code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoFocus
              />
            )}
            {error && <p className="form-error">{error}</p>}
            {submit('Подтвердить', 'Проверяем…')}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setUseBackup((b) => !b)
                setCode('')
              }}
            >
              {useBackup ? 'Ввести код из приложения' : 'Нет телефона? Резервный код'}
            </button>
          </form>
        )}

        {step === 'recover' && (
          <form onSubmit={onRecover} className="stack">
            <h2>Восстановление доступа</h2>
            <p className="muted">Нужен ключ восстановления, который показали при регистрации. Без него и без пароля данные не открыть никому.</p>
            <Field label="Почта" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <label className="field">
              <span>Ключ восстановления</span>
              <textarea className="mono" rows={3} autoCapitalize="characters" autoCorrect="off" spellCheck={false} required placeholder="XXXX-XXXX-…" value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            {error && <p className="form-error">{error}</p>}
            {submit('Дальше', 'Проверяем ключ…')}
          </form>
        )}

        {step === 'recover-new' && (
          <form onSubmit={onRecoverNew} className="stack">
            <h2>Новый пароль</h2>
            <p className="muted">Ключ подошёл. Придумайте новый пароль — на других устройствах нужно будет войти заново.</p>
            <PasswordField label="Новый пароль" autoComplete="new-password" required minLength={MIN_PASSWORD} value={password} onChange={(e) => setPassword(e.target.value)} hint={`Не короче ${MIN_PASSWORD} символов.`} />
            <PasswordField label="Ещё раз" autoComplete="new-password" required value={password2} onChange={(e) => setPassword2(e.target.value)} />
            {error && <p className="form-error">{error}</p>}
            {submit('Сохранить и войти', 'Создаём ключи…')}
          </form>
        )}
      </div>
    </div>
  )
}
