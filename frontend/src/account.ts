// Сценарии аккаунта: криптография на устройстве + запросы к серверу (SPEC.md 5.2, 5.7).
import { api } from './api'
import { stopSync } from './store'
import { delMeta, getMeta, setMeta, wipeLocal, type PendingRecovery, type Session } from './db'
import { derivePasswordKeysAsync } from './crypto/kdf'
import { dropBrowserSubscription } from './reminders/push'
import {
  type Kdf,
  type PasswordKeys,
  WrongKeyError,
  accountKeysFrom,
  fromB64,
  newKdf,
  newPasswordFrom,
  parseRecoveryKey,
  ready,
  recoveryKeys,
  toB64,
  unwrapMasterKey,
} from './crypto/keys'

export const MIN_PASSWORD = 10

type UserOut = { id: string; email: string; totp_enabled: boolean; email_verified: boolean }
type KdfOut = { salt: string; ops: number; mem: number }

const kdfIn = (k: KdfOut): Kdf => ({ salt: fromB64(k.salt), ops: k.ops, mem: k.mem })
const kdfOut = (k: Kdf): KdfOut => ({ salt: toB64(k.salt), ops: k.ops, mem: k.mem })

async function prelogin(email: string): Promise<Kdf> {
  return kdfIn(await api<KdfOut>('POST', '/auth/prelogin', { email }))
}

/** Вход другим пользователем стирает данные прежнего; тот же пользователь — данные остаются. */
async function startSession(user: UserOut, mk: Uint8Array) {
  const prev = await getMeta<Session>('session')
  if (prev && prev.userId !== user.id) await wipeLocal()
  await setMeta('session', {
    userId: user.id,
    email: user.email,
    totpEnabled: user.totp_enabled,
    emailVerified: user.email_verified,
    mk,
  } satisfies Session)
  await delMeta('relogin')
}

// ---------- регистрация ----------

export async function register(email: string, password: string): Promise<void> {
  await ready()
  const kdf = newKdf()
  const acc = accountKeysFrom(kdf, await derivePasswordKeysAsync(password, kdf))
  const res = await api<{ user: UserOut }>('POST', '/auth/register', {
    email,
    kdf: kdfOut(acc.kdf),
    auth_key: toB64(acc.authKey),
    wrapped_mk: toB64(acc.wrappedMk),
    recovery_wrapped_mk: toB64(acc.recoveryWrappedMk),
    recovery_auth_key: toB64(acc.recoveryAuthKey),
  })
  // Код восстановления держим до подтверждения «Я сохранил» — экран не потеряется при перезагрузке.
  await setMeta('pendingRecovery', { code: acc.recoveryCode } satisfies PendingRecovery)
  await startSession(res.user, acc.mk)
}

export async function confirmRecoverySaved() {
  await delMeta('pendingRecovery')
}

// ---------- подтверждение почты ----------

/** Код из письма. Верный — приложение открывается (сессия помечается подтверждённой). */
export async function verifyEmail(session: Session, code: string): Promise<void> {
  const user = await api<UserOut>('POST', '/auth/verify-email', { code })
  if (user.email_verified) await setMeta('session', { ...session, emailVerified: true })
}

export async function resendEmailCode(): Promise<void> {
  await api('POST', '/auth/verify-email/resend', {})
}

// ---------- вход ----------

type LoginOut = { user: UserOut; wrapped_mk: string } | { mfa_required: true; mfa_token: string }

/** Ожидание кода 2FA: ключ-обёртка уже выведен из пароля и живёт только в памяти. */
export type MfaStep = { mfaToken: string; kek: Uint8Array }

export async function login(email: string, password: string): Promise<MfaStep | null> {
  await ready()
  const kdf = await prelogin(email)
  const { kek, authKey } = await derivePasswordKeysAsync(password, kdf)
  const res = await api<LoginOut>('POST', '/auth/login', { email, auth_key: toB64(authKey) })
  if ('mfa_required' in res) return { mfaToken: res.mfa_token, kek }
  await finishLogin(res.user, res.wrapped_mk, kek)
  return null
}

export async function loginSecondFactor(step: MfaStep, code: string): Promise<void> {
  const res = await api<{ user: UserOut; wrapped_mk: string }>('POST', '/auth/login/2fa', { mfa_token: step.mfaToken, code })
  await finishLogin(res.user, res.wrapped_mk, step.kek)
}

async function finishLogin(user: UserOut, wrappedMk: string, kek: Uint8Array) {
  let mk: Uint8Array
  try {
    mk = unwrapMasterKey(fromB64(wrappedMk), kek, 'password')
  } catch (e) {
    // Сервер принял ключ входа, но мастер-ключ не открылся: данные на сервере повреждены.
    if (e instanceof WrongKeyError) throw new Error('Не удалось открыть ключ данных. Напишите в поддержку.')
    throw e
  }
  await startSession(user, mk)
}

// ---------- восстановление по ключу ----------

export type RecoverStep = { token: string; mk: Uint8Array }

export async function recoverStart(email: string, codeText: string): Promise<RecoverStep> {
  await ready()
  const rk = parseRecoveryKey(codeText)
  if (!rk) throw new Error('В коде опечатка или он неполный. Проверьте все 14 групп.')
  const rec = recoveryKeys(rk)
  const res = await api<{ recover_token: string; recovery_wrapped_mk: string }>('POST', '/auth/recover', {
    email,
    recovery_auth_key: toB64(rec.authKey),
  })
  return { token: res.recover_token, mk: unwrapMasterKey(fromB64(res.recovery_wrapped_mk), rec.wrapKey, 'recovery') }
}

async function newPasswordBody(mk: Uint8Array, password: string) {
  const kdf = newKdf()
  const pw: PasswordKeys = await derivePasswordKeysAsync(password, kdf)
  const next = newPasswordFrom(mk, kdf, pw)
  return { kdf: kdfOut(next.kdf), auth_key: toB64(next.authKey), wrapped_mk: toB64(next.wrappedMk) }
}

export async function recoverFinish(step: RecoverStep, newPassword: string): Promise<void> {
  const body = await newPasswordBody(step.mk, newPassword)
  const res = await api<{ user: UserOut }>('POST', '/auth/recover/finish', { recover_token: step.token, ...body })
  await startSession(res.user, step.mk)
}

// ---------- в настройках ----------

async function currentAuthKey(session: Session, password: string): Promise<string> {
  const kdf = await prelogin(session.email)
  return toB64((await derivePasswordKeysAsync(password, kdf)).authKey)
}

export async function changePassword(session: Session, current: string, next: string): Promise<void> {
  await ready()
  const current_auth_key = await currentAuthKey(session, current)
  await api('POST', '/auth/password', { current_auth_key, ...(await newPasswordBody(session.mk, next)) })
}

export async function setupTwoFactor(): Promise<{ secret: string; otpauth_uri: string }> {
  return api('POST', '/me/2fa/setup', {})
}

export async function enableTwoFactor(session: Session, code: string): Promise<string[]> {
  const res = await api<{ backup_codes: string[] }>('POST', '/me/2fa/enable', { code })
  await setMeta('session', { ...session, totpEnabled: true })
  return res.backup_codes
}

export async function disableTwoFactor(session: Session, password: string, code: string): Promise<void> {
  await ready()
  await api('POST', '/me/2fa/disable', { auth_key: await currentAuthKey(session, password), code })
  await setMeta('session', { ...session, totpEnabled: false })
}

/** Проверить сессию на сервере. Отозвана — помечаем, данные на устройстве не трогаем. */
export async function refreshSession(session: Session): Promise<void> {
  try {
    const me = await api<UserOut>('GET', '/me')
    // «Забыли код блокировки» — вход только паролем, даже если сервер ещё считает сессию живой.
    if (session.expired && (await getMeta<boolean>('relogin'))) return
    if (me.totp_enabled !== session.totpEnabled || session.expired || me.email_verified !== (session.emailVerified ?? true)) {
      await setMeta('session', { ...session, totpEnabled: me.totp_enabled, emailVerified: me.email_verified, expired: false })
    }
  } catch (e) {
    if ((e as { status?: number }).status === 401) await setMeta('session', { ...session, expired: true })
  }
}

export type SessionInfo = { id: string; current: boolean; created_at: string; last_seen_at: string; user_agent: string | null }

export async function listSessions(): Promise<SessionInfo[]> {
  return (await api<{ sessions: SessionInfo[] }>('GET', '/me/sessions')).sessions
}

/** Выйти на всех устройствах, кроме этого; ответ — сколько устройств вышло. */
export async function logoutOthers(): Promise<number> {
  return (await api<{ signed_out: number }>('POST', '/me/sessions/logout-others', {})).signed_out
}

export async function revokeSession(id: string): Promise<void> {
  await api('DELETE', `/me/sessions/${id}`)
}

/** Удалить аккаунт: на сервере стирается всё, на этом устройстве — тоже. */
export async function deleteAccount(session: Session, password: string, code?: string): Promise<void> {
  await ready()
  await api('POST', '/me/delete', { auth_key: await currentAuthKey(session, password), ...(code ? { code } : {}) })
  stopSync()
  await dropBrowserSubscription()
  await wipeLocal()
}

export async function logout(): Promise<void> {
  stopSync()
  await dropBrowserSubscription()
  await api('POST', '/auth/logout', {}).catch(() => undefined)
  await wipeLocal()
}
