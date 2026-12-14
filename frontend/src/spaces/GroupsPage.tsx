// «Группы» (SPEC.md 5.9): общие проекты и бюджет с близкими. Создать группу, пригласить по ссылке,
// посмотреть участников, исключить (владелец), выйти или удалить группу.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Copy, Crown, Link2, Send, UserMinus, UserPlus, Users, X } from 'lucide-react'

import { errorText } from '../api'
import { Field, Spinner } from '../components/fields'
import { Sheet } from '../components/Sheet'
import { useMoneySettings } from '../money/model'
import { useSession } from '../session'
import { refreshSpaces, useObjects } from '../store'
import { toast } from '../toast'
import type { Project } from '../tasks/lists'
import { type InviteRow, type Space, createInvite, createSpace, deleteSpace, kickMember, leaveSpace, listInvites, renameSpace, revokeInvite, useSpaces } from './actions'

const MAX_SPACES = 5

export function GroupsPage() {
  const spaces = useSpaces()
  const money = useMoneySettings()
  const [creating, setCreating] = useState(false)
  // Состав и роли — свежие с сервера при каждом открытии экрана.
  useEffect(() => void refreshSpaces(), [])

  return (
    <div className="page">
      <header className="page-head">
        <Link to="/settings" className="icon-btn" aria-label="Назад">
          <ArrowLeft size={20} />
        </Link>
        <div className="grow">
          <h1>Группы</h1>
          <div className="page-sub">Общие списки и бюджет с близкими</div>
        </div>
      </header>

      {spaces === undefined ? null : spaces.length ? (
        <>
          {spaces.map((s) => (
            <SpaceCard key={s.id} space={s} />
          ))}
          {spaces.length < MAX_SPACES && (
            <button className="link-btn center-link" onClick={() => setCreating(true)}>
              <Users size={16} aria-hidden /> Ещё одна группа
            </button>
          )}
        </>
      ) : (
        <div className="empty card">
          <div className="empty-icon">
            <Users size={22} />
          </div>
          <h2>Списки и бюджет на двоих</h2>
          <p>Создайте группу, например «Семья», и пригласите близких по ссылке. Общими можно сделать проекты задач — покупки, дела по дому, — а в «Деньгах» у группы будет свой бюджет.</p>
          <p className="muted small">Всё общее шифруется ключом группы: сервер не видит ни списков, ни сумм.</p>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            Создать группу
          </button>
        </div>
      )}

      <CreateSheet open={creating} onClose={() => setCreating(false)} currency={money.main_currency} />
    </div>
  )
}

function CreateSheet({ open, onClose, currency }: { open: boolean; onClose: () => void; currency: string }) {
  const [name, setName] = useState('Семья')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await createSpace(name.trim(), currency)
      toast(`Группа «${name.trim()}» создана`)
      onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Новая группа">
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <Field label="Название" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required />
        <p className="muted small">У группы будут свой счёт «Общий кошелёк» и категории. Пригласить людей можно сразу после создания.</p>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy || !name.trim()}>
          {busy ? <Spinner /> : 'Создать'}
        </button>
      </form>
    </Sheet>
  )
}

function SpaceCard({ space }: { space: Space }) {
  const s = useSession()
  const myId = s.status === 'in' ? s.session.userId : ''
  const owner = space.role === 'owner'
  const projects = (useObjects<Project>('project') ?? []).filter((p) => p._space === space.id && !p.archived)
  const [link, setLink] = useState<string | null>(null)
  const [inviting, setInviting] = useState(false)
  const [invites, setInvites] = useState<InviteRow[] | null>(null)
  const [invitesOpen, setInvitesOpen] = useState(false)
  const [rename, setRename] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'leave' | 'delete' } | { kind: 'kick'; user: string; email: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const loadInvites = () =>
    listInvites(space.id)
      .then(setInvites)
      .catch(() => setInvites(null))
  useEffect(() => {
    void loadInvites()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- при открытии и смене группы
  }, [space.id])

  const invite = async () => {
    setInviting(true)
    try {
      setLink(await createInvite(space.id))
      void loadInvites()
    } catch (e) {
      toast(errorText(e), { tone: 'error' })
    } finally {
      setInviting(false)
    }
  }

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true)
    try {
      await fn()
      toast(done)
      setConfirm(null)
    } catch (e) {
      toast(errorText(e), { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="group" aria-label={`Группа ${space.name}`}>
      <div className="group-head">
        <h3 className="sec-title">{space.name}</h3>
        <button className="link-btn" onClick={() => setRename(space.name)}>
          Переименовать
        </button>
      </div>
      <div className="card">
        {space.members.map((m) => (
          <div key={m.user_id} className="row">
            <span className="avatar" aria-hidden>
              {m.email[0]?.toUpperCase()}
            </span>
            <div className="grow">
              <div className="ellipsis">
                {m.email}
                {m.user_id === myId && <span className="faint"> · вы</span>}
              </div>
              {m.role === 'owner' && (
                <div className="sub">
                  <Crown size={12} aria-hidden /> владелец
                </div>
              )}
            </div>
            {owner && m.user_id !== myId && (
              <button className="icon-btn icon-btn-sm" aria-label={`Исключить ${m.email}`} onClick={() => setConfirm({ kind: 'kick', user: m.user_id, email: m.email })}>
                <UserMinus size={18} />
              </button>
            )}
          </div>
        ))}
        <button className="row" onClick={() => void invite()} disabled={inviting}>
          <UserPlus size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Пригласить</div>
            <div className="sub">Ссылка для Telegram, WhatsApp или почты</div>
          </div>
          {inviting && <Spinner />}
        </button>
        {!!invites?.length && (
          <button className="row" onClick={() => setInvitesOpen(true)}>
            <Link2 size={20} className="row-icon" aria-hidden />
            <div className="grow">Ждут ответа</div>
            <span className="sub num">{invites.length}</span>
          </button>
        )}
      </div>
      <p className="muted small card-note">
        {projects.length
          ? `Общие проекты: ${projects.map((p) => `«${p.name}»`).join(', ')}.`
          : 'Общих проектов пока нет: в «Задачах» откройте проект и выберите доступ для группы.'}{' '}
        Бюджет группы — в «Деньгах», переключатель вверху.
      </p>
      <button className="link-btn danger center-link" onClick={() => setConfirm({ kind: owner && space.members.length <= 1 ? 'delete' : 'leave' })}>
        {owner && space.members.length <= 1 ? 'Удалить группу' : 'Выйти из группы'}
      </button>
      {owner && space.members.length > 1 && (
        <button className="link-btn danger center-link" onClick={() => setConfirm({ kind: 'delete' })}>
          Удалить группу для всех
        </button>
      )}

      <Sheet open={!!link} onClose={() => setLink(null)} title="Ссылка-приглашение">
        {link && <InviteLink link={link} name={space.name} />}
      </Sheet>

      <Sheet open={invitesOpen} onClose={() => setInvitesOpen(false)} title="Ждут ответа">
        <div className="card">
          {(invites ?? []).map((i) => (
            <div key={i.id} className="row">
              <Link2 size={18} className="row-icon" aria-hidden />
              <div className="grow">
                <div>Ссылка от {new Date(i.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</div>
                <div className="sub">
                  {i.by ? `${i.by} · ` : ''}до {new Date(i.expires_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}
                </div>
              </div>
              <button
                className="icon-btn icon-btn-sm"
                aria-label="Отозвать ссылку"
                onClick={() =>
                  void revokeInvite(space.id, i.id)
                    .then(loadInvites)
                    .then(() => toast('Ссылка больше не работает'))
                    .catch((e) => toast(errorText(e), { tone: 'error' }))
                }
              >
                <X size={18} />
              </button>
            </div>
          ))}
        </div>
        {!invites?.length && <p className="muted center">Неиспользованных ссылок нет.</p>}
      </Sheet>

      <Sheet open={rename !== null} onClose={() => setRename(null)} title="Название группы">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            if (!rename?.trim()) return
            void renameSpace(space.id, rename.trim())
            setRename(null)
          }}
        >
          <Field label="Название" value={rename ?? ''} maxLength={60} onChange={(e) => setRename(e.target.value)} required />
          <p className="muted small">Название видят все участники.</p>
          <button className="btn btn-primary btn-block" disabled={!rename?.trim()}>
            Сохранить
          </button>
        </form>
      </Sheet>

      <Sheet open={!!confirm} onClose={() => setConfirm(null)} title={confirm?.kind === 'kick' ? 'Исключить из группы?' : confirm?.kind === 'delete' ? 'Удалить группу?' : 'Выйти из группы?'}>
        {confirm && (
          <div className="stack">
            <p>
              {confirm.kind === 'kick'
                ? `${confirm.email} больше не увидит новые записи группы «${space.name}». То, что уже было у него на устройстве, там и останется.`
                : confirm.kind === 'delete'
                  ? `Общие проекты, задачи, счета и операции группы «${space.name}» удалятся у всех участников. Вернуть их будет нельзя.`
                  : `Общие проекты и бюджет группы «${space.name}» пропадут с ваших устройств. У остальных участников всё останется. Вернуться можно по новой ссылке.`}
            </p>
            <button
              className="btn btn-danger btn-block"
              disabled={busy}
              onClick={() =>
                void run(
                  confirm.kind === 'kick'
                    ? () => kickMember(space.id, confirm.user)
                    : confirm.kind === 'delete'
                      ? () => deleteSpace(space.id)
                      : () => leaveSpace(space.id),
                  confirm.kind === 'kick' ? `${confirm.email} исключён` : confirm.kind === 'delete' ? 'Группа удалена' : 'Вы вышли из группы',
                )
              }
            >
              {busy ? <Spinner /> : confirm.kind === 'kick' ? 'Исключить' : confirm.kind === 'delete' ? 'Удалить группу' : 'Выйти'}
            </button>
          </div>
        )}
      </Sheet>
    </section>
  )
}

function InviteLink({ link, name }: { link: string; name: string }) {
  const canShare = typeof navigator.share === 'function'
  const copy = () =>
    navigator.clipboard
      .writeText(link)
      .then(() => toast('Ссылка скопирована'))
      .catch(() => toast('Не удалось скопировать — выделите ссылку вручную', { tone: 'error' }))
  return (
    <div className="stack">
      <p>
        Отправьте ссылку тому, кого зовёте в «{name}». Она одноразовая и работает 7 дней. Получатель войдёт или зарегистрируется — и
        нажмёт «Присоединиться».
      </p>
      <input className="invite-link" readOnly value={link} aria-label="Ссылка-приглашение" onFocus={(e) => e.currentTarget.select()} />
      {canShare && (
        <button
          className="btn btn-primary btn-block"
          onClick={() => void navigator.share({ title: `Приглашение в «${name}»`, text: `Присоединяйтесь к группе «${name}»: общие списки и бюджет.`, url: link }).catch(() => undefined)}
        >
          <Send size={18} aria-hidden /> Отправить
        </button>
      )}
      <button className={`btn ${canShare ? 'btn-soft' : 'btn-primary'} btn-block`} onClick={() => void copy()}>
        <Copy size={18} aria-hidden /> Скопировать
      </button>
      <p className="muted small">В ссылке — ключ группы. Пересылайте её только тому, кого приглашаете.</p>
    </div>
  )
}
