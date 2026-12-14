// Подтверждение почты: после регистрации (и после входа, если код так и не ввели) — код из письма.
// До кода сервер не принимает данные, поэтому дальше приложение не пускает. Неподтверждённый
// аккаунт через 3 дня удаляется сам — «Ошиблись адресом?» просто выходит, чтобы зарегистрироваться заново.
import { type FormEvent, useEffect, useState } from 'react'
import { MailCheck } from 'lucide-react'

import { logout, resendEmailCode, verifyEmail } from '../account'
import { errorText } from '../api'
import type { Session } from '../db'
import { Field, Spinner } from '../components/fields'
import { toast } from '../toast'

/** Письмо только что ушло — новое можно запросить через минуту (как и на сервере). */
const RESEND_SECS = 60

export function VerifyEmailScreen({ session }: { session: Session }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(RESEND_SECS)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const submit = async (value: string) => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await verifyEmail(session, value)
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void submit(code)
  }
  const onChange = (value: string) => {
    setCode(value)
    // Вставили или набрали все 6 цифр — проверяем сразу.
    if (value.replace(/\D/g, '').length === 6 && !busy) void submit(value)
  }
  const resend = async () => {
    setError('')
    setSending(true)
    try {
      await resendEmailCode()
      setCode('')
      setWait(RESEND_SECS)
      toast('Отправили новый код')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="auth">
      <div className="auth-card card stack">
        <div className="rk-icon">
          <MailCheck size={26} aria-hidden />
        </div>
        <h2>Подтвердите почту</h2>
        <p className="muted">
          Отправили код на <b className="ink">{session.email}</b>. Введите 6 цифр из письма.
        </p>
        <form onSubmit={onSubmit} className="stack">
          <Field
            label="Код из письма"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            required
            className="code-input"
            value={code}
            onChange={(e) => onChange(e.target.value)}
            autoFocus
          />
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? (
              <>
                <Spinner /> Проверяем…
              </>
            ) : (
              'Подтвердить'
            )}
          </button>
        </form>
        <p className="muted small">Письма нет? Загляните в «Спам». Код действует 30 минут.</p>
        <button type="button" className="link-btn" disabled={wait > 0 || sending} onClick={() => void resend()}>
          {sending ? 'Отправляем…' : wait > 0 ? `Отправить код ещё раз — через ${wait} с` : 'Отправить код ещё раз'}
        </button>
        <button type="button" className="link-btn" onClick={() => void logout()}>
          Ошиблись адресом? Зарегистрироваться заново
        </button>
      </div>
    </div>
  )
}
