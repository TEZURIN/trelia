// Профиль и настройки: защита входа (2FA, пароль), оформление, выход.
import { type FormEvent, type ReactNode, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import { ArrowLeft, ChevronRight, CircleHelp, CloudCheck, CloudOff, Coins, Copy, KeyRound, LockKeyhole, LogOut, Moon, PanelBottom, Paperclip, RefreshCw, ShieldCheck, Download, FileUp, MonitorSmartphone, UserX, Sparkles, Tags, Trash2, Users } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'

import { MIN_PASSWORD, changePassword, deleteAccount, disableTwoFactor, enableTwoFactor, logout, setupTwoFactor } from '../account'
import { errorText } from '../api'
import { formatSize } from '../attachments/model'
import { type Usage, fetchUsage } from '../attachments/transfer'
import { type Session, db } from '../db'
import { buildTime } from '../pwa'
import { type Theme, getTheme, setTheme } from '../theme'
import { toast } from '../toast'
import { Field, PasswordField, Spinner } from '../components/fields'
import { SECTIONS, SECTION_LABEL } from '../components/nav'
import { NavSheet } from '../components/NavSheet'
import { tabIcon } from '../components/navIcon'
import { Sheet } from '../components/Sheet'
import { useNavTabs } from '../components/useNavTabs'
import { CategoriesSheet } from '../money/CategoriesSheet'
import { useSpaces } from '../spaces/actions'
import { CurrencyPicker } from '../money/CurrencyPicker'
import { currencyName } from '../money/currency'
import { useFx } from '../money/fxStore'
import { useMoneySettings } from '../money/model'
import { LearnedSheet } from '../quick/LearnedSheet'
import { RemindersCard } from '../reminders/RemindersCard'
import { getLock } from '../lock/lock'
import { LockSettingsPanel } from '../lock/LockSettings'
import { TRASH_TYPES, trashItems } from '../trash/trash'
import { ExportSheet } from '../export/ExportSheet'
import { DevicesSheet } from '../devices/DevicesSheet'
import { save, syncNow, useSyncState } from '../store'

type Panel = null | 'export' | 'devices' | 'delete' | 'lock' | '2fa-on' | '2fa-off' | 'password' | 'logout' | 'currency' | 'learned' | 'categories' | 'nav'

export function SettingsPage({ session }: { session: Session }) {
  const [panel, setPanel] = useState<Panel>(null)
  const [theme, setThemeState] = useState<Theme>(getTheme)
  const close = () => setPanel(null)
  const navigate = useNavigate()
  const money = useMoneySettings()
  const fx = useFx()
  const sync = useSyncState()
  const nav = useNavTabs()
  const hidden = SECTIONS.filter((k) => !nav.keys.includes(k))
  const lock = useLiveQuery(async () => (await getLock()) ?? null)
  const groups = useSpaces()
  const trashCount = useLiveQuery(async () => trashItems(await db.objects.where('type').anyOf([...TRASH_TYPES]).toArray(), Date.now()).length)

  return (
    <div className="page">
      <header className="page-head">
        <Link to="/" className="icon-btn" aria-label="Назад">
          <ArrowLeft size={20} />
        </Link>
        <div className="grow">
          <h1>Профиль</h1>
          <div className="page-sub">{session.email}</div>
        </div>
      </header>

      <div className="card">
        <Link to="/help" className="row">
          <CircleHelp size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Справка</div>
            <div className="sub">Как пользоваться: задачи, заметки, деньги, группы</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </Link>
      </div>

      <h3 className="sec-title">Вместе</h3>
      <div className="card">
        <Link to="/groups" className="row">
          <Users size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Группы</div>
            <div className="sub">{groups?.length ? groups.map((g) => g.name).join(', ') : 'Общие списки и бюджет с близкими'}</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </Link>
      </div>

      <h3 className="sec-title">Защита</h3>
      <div className="card">
        <button className="row" onClick={() => setPanel('lock')}>
          <LockKeyhole size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Блокировка кодом</div>
            <div className="sub">Код или лицо при входе в приложение на этом устройстве</div>
          </div>
          <span className={`badge ${lock ? 'badge-on' : 'badge-off'}`}>{lock ? 'Вкл' : 'Выкл'}</span>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        <button className="row" onClick={() => setPanel(session.totpEnabled ? '2fa-off' : '2fa-on')}>
          <ShieldCheck size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Двухфакторная защита</div>
            <div className="sub">Код из Authy, Google Authenticator, Aegis</div>
          </div>
          <span className={`badge ${session.totpEnabled ? 'badge-on' : 'badge-off'}`}>{session.totpEnabled ? 'Вкл' : 'Выкл'}</span>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        <button className="row" onClick={() => setPanel('password')}>
          <KeyRound size={20} className="row-icon" aria-hidden />
          <div className="grow">Сменить пароль</div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        <button className="row" onClick={() => setPanel('devices')}>
          <MonitorSmartphone size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Устройства</div>
            <div className="sub">Где выполнен вход · выйти на других</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
      </div>

      <h3 className="sec-title">Деньги</h3>
      <div className="card">
        <button className="row" onClick={() => setPanel('currency')}>
          <Coins size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Основная валюта</div>
            <div className="sub">{currencyName(money.main_currency)} — в ней итоги и расходы по категориям</div>
          </div>
          <span className="sub num">{money.main_currency}</span>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        <button className="row" onClick={() => setPanel('categories')}>
          <Tags size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Категории</div>
            <div className="sub">Свои категории, иконки, цвета и порядок</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
      </div>
      {fx && (
        <p className="muted small card-note">
          Курсы на {new Date(`${fx.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}:{' '}
          {fx.sources.map((src, i) => (
            <span key={src}>
              {i > 0 && ', '}
              {src.startsWith('ExchangeRate-API') ? (
                <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener noreferrer">
                  Rates By Exchange Rate API
                </a>
              ) : (
                src
              )}
            </span>
          ))}
          . В операции сохраняется курс на день записи.
        </p>
      )}

      <h3 className="sec-title">Напоминания</h3>
      <RemindersCard />
      <p className="muted small card-note">Сервер знает только время напоминаний; текст шифруется на устройстве.</p>

      <h3 className="sec-title">Быстрый ввод</h3>
      <div className="card">
        <button className="row" onClick={() => setPanel('learned')}>
          <Sparkles size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Что приложение запомнило</div>
            <div className="sub">Слова, по которым вы исправляли тип и категорию</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
      </div>

      <h3 className="sec-title">Данные</h3>
      <div className="card">
        <Link to="/trash" className="row">
          <Trash2 size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Корзина</div>
            <div className="sub">Удалённые задачи, заметки и операции — 30 дней</div>
          </div>
          {!!trashCount && <span className="sub num">{trashCount}</span>}
          <ChevronRight size={18} className="faint" aria-hidden />
        </Link>
        <button className="row" onClick={() => setPanel('export')}>
          <Download size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Экспорт данных</div>
            <div className="sub">Архив: заметки для Obsidian, задачи, операции для Excel</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        <Link to="/import" className="row">
          <FileUp size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Импорт</div>
            <div className="sub">Из Todoist, Evernote, Monefy и банков</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </Link>
      </div>

      <h3 className="sec-title">Синхронизация</h3>
      <div className="card">
        <button className="row" onClick={() => void syncNow()}>
          {sync.status === 'offline' || sync.status === 'error' ? <CloudOff size={20} className="row-icon" aria-hidden /> : <CloudCheck size={20} className="row-icon" aria-hidden />}
          <div className="grow">
            <div>{sync.status === 'syncing' ? 'Синхронизация…' : sync.status === 'offline' ? 'Нет связи с сервером' : sync.status === 'error' ? 'Синхронизация не удалась' : 'Данные сохранены на сервере'}</div>
            {sync.status === 'error' && sync.message && <div className="sub danger-text">{sync.message}</div>}
            <div className="sub">
              {sync.pending ? `Ждут отправки: ${sync.pending}` : 'Всё отправлено'}
              {sync.live ? ' · правки с других устройств приходят сразу' : sync.lastOk ? ` · проверено в ${new Date(sync.lastOk).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </div>
          </div>
          <RefreshCw size={18} className="faint" aria-label="Обновить" />
        </button>
        <StorageRow lastOk={sync.lastOk} />
      </div>

      <h3 className="sec-title">Нижняя панель</h3>
      <div className="card">
        <button className="row" onClick={() => setPanel('nav')}>
          <PanelBottom size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Вкладки</div>
            <div className="sub ellipsis">{nav.tabs.map((t) => (t.kind === 'tag' ? `#${t.label}` : t.label)).join(' · ')}</div>
          </div>
          <ChevronRight size={18} className="faint" aria-hidden />
        </button>
        {/* Раздел убрали из панели — он остаётся здесь. */}
        {hidden.map((k) => {
          const Icon = tabIcon({ kind: k, key: k })
          return (
            <Link key={k} to={`/${k}`} className="row">
              <Icon size={20} className="row-icon" aria-hidden />
              <div className="grow">
                <div>{SECTION_LABEL[k]}</div>
                <div className="sub">Нет в панели — открыть отсюда</div>
              </div>
              <ChevronRight size={18} className="faint" aria-hidden />
            </Link>
          )
        })}
      </div>

      <h3 className="sec-title">Оформление</h3>
      <div className="card card-pad">
        <div className="row-inline">
          <Moon size={20} className="row-icon" aria-hidden />
          <span className="grow">Тема</span>
          <div className="seg seg-sm" role="radiogroup" aria-label="Тема">
            {(
              [
                ['light', 'День'],
                ['dark', 'Ночь'],
                ['system', 'Как в системе'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                role="radio"
                aria-checked={theme === value}
                onClick={() => {
                  setTheme(value)
                  setThemeState(value)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 22 }}>
        <button className="row danger" onClick={() => setPanel('logout')}>
          <LogOut size={20} aria-hidden />
          <div className="grow">Выйти</div>
        </button>
      </div>
      <button className="link-btn center-link danger-text" onClick={() => setPanel('delete')}>
        <UserX size={16} aria-hidden /> Удалить аккаунт
      </button>
      <p className="version">Версия от {new Date(buildTime).toLocaleString('ru-RU')}</p>

      <ExportSheet open={panel === 'export'} onClose={close} />
      <DevicesSheet open={panel === 'devices'} onClose={close} />
      <Sheet open={panel === 'delete'} onClose={close} title="Удалить аккаунт?">
        {panel === 'delete' && (
          <DeleteAccount
            session={session}
            onExport={() => setPanel('export')}
            onDone={() => {
              navigate('/', { replace: true })
              toast('Аккаунт удалён')
            }}
          />
        )}
      </Sheet>
      <Sheet open={panel === 'lock'} onClose={close} title="Блокировка кодом">
        {panel === 'lock' && lock !== undefined && <LockSettingsPanel lock={lock ?? undefined} email={session.email} onDone={close} />}
      </Sheet>
      <Sheet open={panel === '2fa-on'} onClose={close} title="Двухфакторная защита">
        {panel === '2fa-on' && <EnableTwoFactor session={session} onDone={close} />}
      </Sheet>
      <Sheet open={panel === '2fa-off'} onClose={close} title="Выключить защиту">
        {panel === '2fa-off' && <DisableTwoFactor session={session} onDone={close} />}
      </Sheet>
      <Sheet open={panel === 'password'} onClose={close} title="Новый пароль">
        {panel === 'password' && <ChangePassword session={session} onDone={close} />}
      </Sheet>
      <CurrencyPicker
        open={panel === 'currency'}
        onClose={close}
        value={money.main_currency}
        top={money.currencies}
        onPick={(code) =>
          void save('settings', money.id, {
            main_currency: code,
            currencies: [code, ...money.currencies.filter((c) => c !== code)].slice(0, 8),
          })
        }
      />
      <LearnedSheet open={panel === 'learned'} onClose={close} />
      <CategoriesSheet open={panel === 'categories'} onClose={close} />
      <NavSheet open={panel === 'nav'} onClose={close} />
      <Sheet open={panel === 'logout'} onClose={close} title="Выйти из аккаунта?">
        <p className="muted">Данные на этом устройстве будут удалены. На сервере они остаются — войдите снова, и они вернутся.</p>
        {sync.pending > 0 && <p className="form-error" style={{ marginTop: 12 }}>Ещё не отправлено изменений: {sync.pending}. Если выйти сейчас, они пропадут. Подождите, пока появится связь.</p>}
        <div className="stack" style={{ marginTop: 16 }}>
          <button className="btn btn-danger btn-block" onClick={() => {
              // После следующего входа — на «Сегодня», а не обратно в профиль.
              navigate('/', { replace: true })
              void logout()
            }}>
            Выйти
          </button>
          <button className="btn btn-ghost btn-block" onClick={close}>
            Остаться
          </button>
        </div>
      </Sheet>
    </div>
  )
}

/** Место под вложения на сервере и что ещё не загружено с этого устройства. */
function StorageRow({ lastOk }: { lastOk?: number }) {
  const [usage, setUsage] = useState<Usage | null>(null)
  const waiting = useLiveQuery(() => db.files.where('state').equals('upload').count(), []) ?? 0
  useEffect(() => {
    let alive = true
    fetchUsage()
      .then((u) => alive && setUsage(u))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [lastOk])
  return (
    <div className="row">
      <Paperclip size={20} className="row-icon" aria-hidden />
      <div className="grow">
        <div>Вложения</div>
        <div className="sub">
          {usage ? `Занято ${formatSize(usage.used)} из ${formatSize(usage.quota)}` : 'Сколько занято — узнаем, когда будет связь'}
          {waiting ? ` · ждут загрузки: ${waiting}` : ''}
        </div>
      </div>
    </div>
  )
}

function useSubmit() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = (fn: () => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function SubmitButton({ busy, children, busyLabel = 'Проверяем…' }: { busy: boolean; children: ReactNode; busyLabel?: string }) {
  return (
    <button className="btn btn-primary btn-block" disabled={busy}>
      {busy ? (
        <>
          <Spinner /> {busyLabel}
        </>
      ) : (
        children
      )}
    </button>
  )
}

function EnableTwoFactor({ session, onDone }: { session: Session; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; svg: string } | null>(null)
  const [code, setCode] = useState('')
  const [backup, setBackup] = useState<string[] | null>(null)
  const { busy, error, run } = useSubmit()

  useEffect(() => {
    let alive = true
    setupTwoFactor()
      .then(async (s) => {
        const svg = await QRCode.toString(s.otpauth_uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
        if (alive) setSetup({ secret: s.secret, svg })
      })
      .catch((e) => toast(errorText(e), { tone: 'error' }))
    return () => {
      alive = false
    }
  }, [])

  const onEnable = run(async () => {
    setBackup(await enableTwoFactor(session, code))
  })

  if (backup) {
    return (
      <div className="stack">
        <p>Защита включена. Сохраните резервные коды — каждый срабатывает один раз, если телефона нет под рукой.</p>
        <ol className="backup-grid mono">
          {backup.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
        <button
          className="btn btn-soft btn-block"
          onClick={() => {
            void navigator.clipboard.writeText(backup.join('\n')).then(
              () => toast('Коды скопированы'),
              () => toast('Не удалось скопировать', { tone: 'error' }),
            )
          }}
        >
          <Copy size={18} aria-hidden /> Копировать коды
        </button>
        <button className="btn btn-primary btn-block" onClick={onDone}>
          Готово
        </button>
      </div>
    )
  }

  return (
    <form className="stack" onSubmit={onEnable}>
      <p className="muted">Отсканируйте QR-код в приложении-аутентификаторе и введите код, который оно покажет.</p>
      <div className="qr" aria-label="QR-код для приложения" dangerouslySetInnerHTML={setup ? { __html: setup.svg } : undefined}>
        {setup ? undefined : <Spinner />}
      </div>
      {setup && (
        <details className="secret">
          <summary>Не сканируется? Ввести ключ вручную</summary>
          <code className="mono">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
        </details>
      )}
      <Field label="Код из приложения" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required className="code-input" value={code} onChange={(e) => setCode(e.target.value)} />
      {error && <p className="form-error">{error}</p>}
      <SubmitButton busy={busy}>Включить</SubmitButton>
    </form>
  )
}

function DisableTwoFactor({ session, onDone }: { session: Session; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, run } = useSubmit()
  const onSubmit = run(async () => {
    await disableTwoFactor(session, password, code)
    toast('Двухфакторная защита выключена')
    onDone()
  })
  return (
    <form className="stack" onSubmit={onSubmit}>
      <p className="muted">Чтобы выключить защиту, нужны и пароль, и код — одной украденной сессии мало.</p>
      <PasswordField label="Пароль" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      <Field label="Код из приложения или резервный" autoComplete="one-time-code" autoCapitalize="none" required value={code} onChange={(e) => setCode(e.target.value)} />
      {error && <p className="form-error">{error}</p>}
      <SubmitButton busy={busy}>Выключить</SubmitButton>
    </form>
  )
}

function ChangePassword({ session, onDone }: { session: Session; onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [next2, setNext2] = useState('')
  const { busy, error, run } = useSubmit()
  const onSubmit = run(async () => {
    if (next.length < MIN_PASSWORD) throw new Error(`Пароль — не короче ${MIN_PASSWORD} символов.`)
    if (next !== next2) throw new Error('Пароли не совпадают.')
    await changePassword(session, current, next)
    toast('Пароль изменён. На других устройствах нужно войти заново.')
    onDone()
  })
  return (
    <form className="stack" onSubmit={onSubmit}>
      <PasswordField label="Текущий пароль" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      <PasswordField label="Новый пароль" autoComplete="new-password" required minLength={MIN_PASSWORD} value={next} onChange={(e) => setNext(e.target.value)} hint={`Не короче ${MIN_PASSWORD} символов. Данные перешифровывать не нужно — меняется только ключ к ним.`} />
      <PasswordField label="Новый пароль ещё раз" autoComplete="new-password" required value={next2} onChange={(e) => setNext2(e.target.value)} />
      {error && <p className="form-error">{error}</p>}
      <SubmitButton busy={busy} busyLabel="Создаём ключи…">
        Сменить пароль
      </SubmitButton>
    </form>
  )
}

function DeleteAccount({ session, onExport, onDone }: { session: Session; onExport: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const { busy, error, run } = useSubmit()
  const onSubmit = run(async () => {
    await deleteAccount(session, password, session.totpEnabled ? code : undefined)
    onDone()
  })
  return (
    <form className="stack" onSubmit={onSubmit}>
      <p className="muted">Сотрётся навсегда — вернуть будет нельзя:</p>
      <ul className="del-list">
        <li>все задачи, заметки, операции и вложения — на сервере и на всех устройствах;</li>
        <li>вход на всех устройствах;</li>
        <li>адрес {session.email} освободится.</li>
      </ul>
      <button type="button" className="btn btn-soft btn-block" onClick={onExport}>
        <Download size={18} aria-hidden /> Сначала скачать архив
      </button>
      <PasswordField label="Пароль — для подтверждения" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      {session.totpEnabled && (
        <Field label="Код из приложения или резервный" autoComplete="one-time-code" autoCapitalize="none" required value={code} onChange={(e) => setCode(e.target.value)} />
      )}
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-danger btn-block" disabled={busy}>
        {busy ? (
          <>
            <Spinner /> Удаляем…
          </>
        ) : (
          'Удалить аккаунт навсегда'
        )}
      </button>
    </form>
  )
}
