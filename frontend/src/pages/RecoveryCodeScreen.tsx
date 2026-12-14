// Ключ восстановления показывается один раз, сразу после регистрации. Пока пользователь
// не подтвердит, что сохранил его, приложение дальше не пускает (код держится в локальной базе).
import { useState } from 'react'
import { Copy, Download, KeyRound } from 'lucide-react'

import { confirmRecoverySaved } from '../account'
import { brand } from '../brand'
import type { PendingRecovery, Session } from '../db'
import { toast } from '../toast'

export function RecoveryCodeScreen({ session, pending }: { session: Session; pending: PendingRecovery }) {
  const [saved, setSaved] = useState(false)
  const groups = pending.code.split('-')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pending.code)
      toast('Ключ скопирован')
    } catch {
      toast('Не удалось скопировать — перепишите вручную', { tone: 'error' })
    }
  }
  const download = () => {
    const text = `${brand.name} — ключ восстановления\nАккаунт: ${session.email}\n\n${pending.code}\n\nХраните отдельно от пароля. Без пароля и без этого ключа данные не открыть.\n`
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'ключ-восстановления.txt' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="auth">
      <div className="auth-card card stack">
        <div className="rk-icon">
          <KeyRound size={26} aria-hidden />
        </div>
        <h2>Ключ восстановления</h2>
        <p className="muted">Если забудете пароль, этот ключ — единственный способ вернуть данные. Мы его не храним и прислать не сможем.</p>
        <ol className="rk-grid mono" aria-label="Ключ восстановления, 14 групп">
          {groups.map((g, i) => (
            <li key={i}>{g}</li>
          ))}
        </ol>
        <div className="row-btns">
          <button className="btn btn-soft" onClick={copy}>
            <Copy size={18} aria-hidden /> Копировать
          </button>
          <button className="btn btn-soft" onClick={download}>
            <Download size={18} aria-hidden /> Скачать
          </button>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>Я сохранил ключ в надёжном месте — не рядом с паролем</span>
        </label>
        <button className="btn btn-primary btn-block" disabled={!saved} onClick={() => void confirmRecoverySaved()}>
          Продолжить
        </button>
      </div>
    </div>
  )
}
