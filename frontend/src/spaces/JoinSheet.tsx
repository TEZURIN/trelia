// Открыли приложение по ссылке-приглашению (spaces/actions.ts → captureInvite): после входа — «Присоединиться?».
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { errorText } from '../api'
import { Spinner } from '../components/fields'
import { Sheet } from '../components/Sheet'
import { toast } from '../toast'
import { type OpenedInvite, type PendingInvite, acceptPending, clearPendingInvite, openPending, pendingInvite } from './actions'

const people = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? 'участник' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'участника' : 'участников')

export function JoinSheet() {
  const [pending, setPending] = useState<PendingInvite | null>(() => pendingInvite())
  const [opened, setOpened] = useState<OpenedInvite | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!pending) return
    let alive = true
    openPending(pending)
      .then((o) => alive && setOpened(o))
      .catch((e) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [pending])

  const close = () => {
    clearPendingInvite()
    setPending(null)
  }

  const join = async () => {
    if (!pending || !opened) return
    setBusy(true)
    try {
      await acceptPending(pending, opened)
      toast(`Вы в группе «${opened.name}»`, { action: { label: 'Открыть', onClick: () => navigate('/groups') } })
      setPending(null)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={!!pending} onClose={close} title="Приглашение в группу">
      {error ? (
        <div className="stack">
          <p>{error}</p>
          <button className="btn btn-soft btn-block" onClick={close}>
            Закрыть
          </button>
        </div>
      ) : !opened ? (
        <div className="center" aria-busy="true">
          <Spinner />
        </div>
      ) : opened.already_member ? (
        <div className="stack">
          <p>Вы уже в группе «{opened.name}».</p>
          <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void join()}>
            {busy ? <Spinner /> : 'Хорошо'}
          </button>
        </div>
      ) : (
        <div className="stack join-card">
          <span className="avatar" aria-hidden>
            {opened.name[0]?.toUpperCase()}
          </span>
          <p>
            {opened.invited_by ? <b>{opened.invited_by}</b> : 'Вас'} {opened.invited_by ? 'приглашает вас' : 'приглашают'} в группу <b>«{opened.name}»</b> · {opened.members}{' '}
            {people(opened.members)}.
          </p>
          <p className="muted small">
            Вы увидите общие проекты и бюджет группы, участники — то, что вы в неё добавите. Ваши личные задачи, заметки и деньги остаются
            только вашими.
          </p>
          <button className="btn btn-primary btn-block" disabled={busy} onClick={() => void join()}>
            {busy ? <Spinner /> : 'Присоединиться'}
          </button>
          <button className="btn btn-soft btn-block" disabled={busy} onClick={close}>
            Не сейчас
          </button>
        </div>
      )}
    </Sheet>
  )
}
