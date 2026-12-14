// Группы (SPEC.md 5.9): создать, пригласить по ссылке, вступить, выйти, исключить.
// Ключ группы — случайные 32 байта; у участников он лежит в личной записи space_key (шифруется их ключом),
// в приглашении — зашифрован секретом из ссылки после «#» (до сервера он не доходит).
import { useLiveQuery } from 'dexie-react-hooks'

import { api } from '../api'
import { fromB64, fromB64Url, inviteProof, newSecret, openInvite, ready, sealInvite, toB64, toB64Url } from '../crypto/keys'
import { db, getMeta } from '../db'
import { seedSpace } from '../money/model'
import { type SpaceInfo, type SpaceMember, addSpaceKey, forgetSpace, newId, refreshSpaces, save, spaceKey, syncNow } from '../store'

export type Space = { id: string; name: string; role: 'owner' | 'member'; members: SpaceMember[] }

/** Группы этого пользователя: ключ на устройстве + состав с сервера (последний известный) + название. */
export function useSpaces(): Space[] | undefined {
  return useLiveQuery(async () => {
    const info = (await getMeta<SpaceInfo[]>('spaces')) ?? []
    const keys = (await db.objects.where('type').equals('space_key').toArray()).filter((r) => !r.space && !r.data.deleted && r.data.key)
    const ids = [...new Set(keys.map((r) => r.data.space_id as string))]
    const names = new Map((await db.objects.bulkGet(ids)).map((r, i) => [ids[i], (r?.data.name as string | undefined) ?? '']))
    const order = (id: string) => {
      const i = info.findIndex((x) => x.id === id)
      return i < 0 ? info.length : i
    }
    return ids
      .sort((a, b) => order(a) - order(b))
      .map((id) => {
        const i = info.find((x) => x.id === id)
        return { id, name: names.get(id) || 'Группа', role: i?.role ?? 'member', members: i?.members ?? [] }
      })
  }, [])
}

/** Создать группу: на сервере — пустая лента, на устройстве — ключ, название, категории и общий счёт. Нужна сеть. */
export async function createSpace(name: string, currency: string): Promise<string> {
  const id = newId()
  const key = newSecret()
  await api('POST', '/spaces', { id })
  await addSpaceKey(id, key)
  await save('space', id, { name }, { space: id })
  await seedSpace(id, currency)
  await refreshSpaces()
  void syncNow()
  return id
}

export async function renameSpace(space: string, name: string) {
  await save('space', space, { name }, { space })
}

// ---------- приглашения ----------

type Sealed = { space_id: string; key: string; name: string }

/** Ссылка-приглашение: одноразовая, 7 дней. */
export async function createInvite(space: string): Promise<string> {
  const key = await spaceKey(space)
  if (!key) throw new Error('Ключа группы нет на этом устройстве.')
  const name = ((await db.objects.get(space))?.data.name as string | undefined) ?? ''
  const id = newId()
  const secret = newSecret()
  const sealed = sealInvite(secret, id, { space_id: space, key: toB64(key), name } satisfies Sealed)
  await api('POST', `/spaces/${space}/invites`, { id, sealed: toB64(sealed), proof: toB64(inviteProof(secret)) })
  return `${location.origin}/join/${id}#${toB64Url(secret)}`
}

export type InviteRow = { id: string; created_at: string; expires_at: string; by: string | null }

export function listInvites(space: string): Promise<InviteRow[]> {
  return api<InviteRow[]>('GET', `/spaces/${space}/invites`)
}

export function revokeInvite(space: string, invite: string): Promise<void> {
  return api('DELETE', `/spaces/${space}/invites/${invite}`)
}

/** Приглашение, по которому открыли приложение: ждёт входа, потом — «Присоединиться?». */
export type PendingInvite = { id: string; secret: string }
const PENDING = 'trelia.pendingInvite'

/** Открыли ссылку /join/<id>#<секрет>: запомнить и убрать из адреса (секрет не должен остаться в истории). */
export function captureInvite(loc: Location = location): void {
  const m = /^\/join\/([0-9a-f-]{36})\/?$/i.exec(loc.pathname)
  if (!m) return
  const secret = loc.hash.slice(1)
  // 32 байта в base64url без «=» — 43 знака. Без libsodium: он ещё не загружен при запуске.
  // Ссылку обрезали при копировании — просто открыть приложение.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m[1]) && /^[A-Za-z0-9_-]{43}$/.test(secret))
    localStorage.setItem(PENDING, JSON.stringify({ id: m[1].toLowerCase(), secret } satisfies PendingInvite))
  history.replaceState(null, '', '/')
}

export function pendingInvite(): PendingInvite | null {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING) ?? 'null') as PendingInvite | null
    return v?.id && v.secret ? v : null
  } catch {
    return null
  }
}

export function clearPendingInvite() {
  localStorage.removeItem(PENDING)
}

export type OpenedInvite = { space_id: string; name: string; key: string; invited_by: string | null; members: number; already_member: boolean }

/** Открыть приглашение: сервер отдаёт зашифрованное, ключ группы и название расшифровываются здесь. */
export async function openPending(p: PendingInvite): Promise<OpenedInvite> {
  await ready()
  const secret = fromB64Url(p.secret)
  const view = await api<{ space_id: string; sealed: string; invited_by: string | null; members: number; already_member: boolean }>(
    'POST',
    `/invites/${p.id}/open`,
    { proof: toB64(inviteProof(secret)) },
  )
  const inner = openInvite<Sealed>(secret, p.id, fromB64(view.sealed))
  if (inner.space_id !== view.space_id) throw new Error('Приглашение повреждено.')
  return { space_id: inner.space_id, name: inner.name, key: inner.key, invited_by: view.invited_by, members: view.members, already_member: view.already_member }
}

export async function acceptPending(p: PendingInvite, opened: OpenedInvite): Promise<void> {
  await api('POST', `/invites/${p.id}/accept`, { proof: toB64(inviteProof(fromB64Url(p.secret))) })
  await addSpaceKey(opened.space_id, fromB64(opened.key))
  clearPendingInvite()
  await refreshSpaces()
  await syncNow()
}

// ---------- состав ----------

export async function leaveSpace(space: string) {
  await api('POST', `/spaces/${space}/leave`, {})
  await forgetSpace(space)
  await refreshSpaces()
}

export async function deleteSpace(space: string) {
  await api('DELETE', `/spaces/${space}`)
  await forgetSpace(space)
  await refreshSpaces()
}

export async function kickMember(space: string, user: string) {
  await api('DELETE', `/spaces/${space}/members/${user}`)
  await refreshSpaces()
}

/** «anna@example.com» → «anna»: подпись «кто добавил». */
export function shortName(email: string): string {
  return email.split('@')[0]
}
