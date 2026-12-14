import { type CSSProperties, type InputHTMLAttributes, type ReactNode, useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId()
  return (
    <label className="field" htmlFor={id}>
      <span>{label}</span>
      <input id={id} {...input} />
      {hint && <small className="hint">{hint}</small>}
    </label>
  )
}

export function PasswordField({ label, hint, ...input }: FieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return (
    <div className="field">
      <label htmlFor={id}>
        <span className="field-label">{label}</span>
      </label>
      <div className="password-wrap">
        <input id={id} type={visible ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...input} />
        <button type="button" aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'} onClick={() => setVisible((v) => !v)}>
          {visible ? <EyeOff size={20} /> : <Eye size={20} />}
        </button>
      </div>
      {hint && <small className="hint">{hint}</small>}
    </div>
  )
}

export function Spinner() {
  return <span className="spin" aria-hidden />
}

/** Длина текста — в CSS (--len): крупная сумма уменьшает шрифт, а не вылезает и не обрезается (см. .stat .v). */
export const fitLen = (text: string) => ({ '--len': Math.max(8, text.length) }) as CSSProperties
