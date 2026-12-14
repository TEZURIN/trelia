// «Устройства»: где выполнен вход. Это устройство — первым и с отметкой; на остальных — «Выйти»
// по одному или «Выйти на других устройствах» сразу. Список — только с сервера (нужна связь).
import { useEffect, useState } from 'react'
import { Laptop, LogOut, Smartphone, Tablet } from 'lucide-react'

import { type SessionInfo, listSessions, logoutOthers, revokeSession } from '../account'
import { errorText } from '../api'
import { Sheet } from '../components/Sheet'
import { Spinner } from '../components/fields'
import { toast } from '../toast'
import { type DeviceKind, describeDevice, seenLabel } from './device'

const ICON: Record<DeviceKind, typeof Laptop> = { phone: Smartphone, tablet: Tablet, computer: Laptop }
const title = (s: SessionInfo) => {
  const d = describeDevice(s.user_agent)
  return d.browser ? `${d.name} · ${d.browser}` : d.name
}
const since = (iso: string) => {
  const d = new Date(iso)
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
}

export function DevicesSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Устройства">
      {open && <Devices />}
    </Sheet>
  )
}

function Devices() {
  const [list, setList] = useState<SessionInfo[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    let alive = true
    listSessions()
      .then((l) => alive && setList(l))
      .catch((e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [])

  const others = list?.filter((s) => !s.current) ?? []

  const signOut = async (s: SessionInfo) => {
    setBusy(s.id)
    try {
      await revokeSession(s.id)
      setList((l) => l?.filter((x) => x.id !== s.id) ?? null)
      toast(`Вышли: ${title(s)}`)
    } catch (e) {
      toast(errorText(e), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const signOutOthers = async () => {
    setBusy('others')
    try {
      const n = await logoutOthers()
      setList((l) => l?.filter((x) => x.current) ?? null)
      toast(n ? `Вышли на других устройствах: ${n}` : 'Других устройств нет')
    } catch (e) {
      toast(errorText(e), { tone: 'error' })
    } finally {
      setBusy(null)
    }
  }

  if (error) return <p className="form-error">{error}</p>
  if (!list)
    return (
      <p className="muted dev-loading">
        <Spinner /> Загружаем список…
      </p>
    )

  return (
    <div className="stack">
      <p className="muted small">Где выполнен вход в аккаунт. Не узнаёте устройство — выйдите на нём и смените пароль.</p>
      <ul className="card dev-list" aria-label="Устройства">
        {list.map((s) => {
          const Icon = ICON[describeDevice(s.user_agent).kind]
          return (
            <li key={s.id} className="row dev-row">
              <Icon size={20} className="row-icon" aria-hidden />
              <div className="grow">
                <div className="ellipsis">{title(s)}</div>
                <div className="sub">
                  {s.current ? (
                    <span className="dev-here">Это устройство</span>
                  ) : (
                    <>
                      {seenLabel(s.last_seen_at, now)} · вход {since(s.created_at)}
                    </>
                  )}
                </div>
              </div>
              {!s.current && (
                <button className="btn btn-ghost btn-sm" disabled={!!busy} aria-busy={busy === s.id} aria-label={`Выйти: ${title(s)}`} onClick={() => void signOut(s)}>
                  {busy === s.id ? <Spinner /> : 'Выйти'}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {others.length > 0 ? (
        <button className="btn btn-danger btn-block" disabled={!!busy} aria-busy={busy === 'others'} onClick={() => void signOutOthers()}>
          {busy === 'others' ? <Spinner /> : <LogOut size={18} aria-hidden />} Выйти на других устройствах
        </button>
      ) : (
        <p className="sub faint center">Других устройств нет.</p>
      )}
    </div>
  )
}
