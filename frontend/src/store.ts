// Данные модулей в приложении: движок синхронизации для текущего пользователя + хуки для экранов.
//   save('account', id, {...}) — правка сразу в IndexedDB (экран обновится сам), отправка — следом.
// Группы (SPEC.md 5.9): у каждой свой движок и ключ; куда сохранить объект, save решает сам — задача
// живёт там же, где её проект, операция — где её счёт (spaceFor). Смена проекта/счёта = переезд.
// Синхронизация: при входе, после правок (через 400 мс), при возвращении в приложение,
// при появлении сети и сразу, как сервер скажет «есть новое» (SSE /sync/events, пока приложение на
// экране). Нет потока событий — раз в 30 с; есть — для страховки раз в 5 минут.
import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'

import { ApiError, api, setUnauthorizedHandler } from './api'
import { kickFiles } from './attachments/transfer'
import { fromB64, ready, toB64 } from './crypto/keys'
import { type ObjRow, type Session, db, getMeta, setMeta } from './db'
import { SyncEngine, type Transport } from './sync/engine'
import { maxClock } from './sync/merge'
import { toast } from './toast'

export type SyncState = {
  status: 'idle' | 'syncing' | 'offline' | 'error'
  pending: number
  lastOk?: number
  /** Поток «есть новое» открыт: правки с других устройств приходят сразу. */
  live?: boolean
  /** Почему не удалось (например, место закончилось) — показывается в настройках. */
  message?: string
}

let engine: SyncEngine | null = null
/** Движки групп: id группы → движок (ключ группы — из личной записи space_key). */
const spaceEngines = new Map<string, SyncEngine>()
let me: { userId: string; node: string } | null = null

// Сессию закрыли на сервере — пометить: экран входа попросит пароль, данные и очередь на устройстве целы.
setUnauthorizedHandler(() => {
  void getMeta<Session>('session').then(async (s) => {
    if (s && !s.expired) await setMeta('session', { ...s, expired: true })
  })
})
let state: SyncState = { status: 'idle', pending: 0 }
const listeners = new Set<() => void>()
const setState = (s: Partial<SyncState>) => {
  state = { ...state, ...s }
  listeners.forEach((l) => l())
}

function transportAt(base: string): Transport {
  return {
    async push(items) {
      const res = await api<{ results: Array<{ status: 'ok' | 'conflict'; id: string; seq: number; ciphertext?: string | null }>; head: number }>(
        'POST',
        `${base}/sync/push`,
        { items: items.map((i) => ({ id: i.id, base_seq: i.base_seq, ciphertext: toB64(i.ciphertext) })) },
      )
      return {
        head: res.head,
        results: res.results.map((r) =>
          r.status === 'ok' ? { status: 'ok' as const, id: r.id, seq: r.seq } : { status: 'conflict' as const, id: r.id, seq: r.seq, ciphertext: r.ciphertext ? fromB64(r.ciphertext) : null },
        ),
      }
    },
    async pull(since, limit) {
      const res = await api<{ items: Array<{ id: string; seq: number; ciphertext: string }>; last_seq: number; more: boolean }>(
        'GET',
        `${base}/sync/pull?since=${since}${limit ? `&limit=${limit}` : ''}`,
      )
      return { ...res, items: res.items.map((i) => ({ ...i, ciphertext: fromB64(i.ciphertext) })) }
    },
  }
}

const transport = transportAt('')

async function deviceNode(): Promise<string> {
  let node = await getMeta<string>('node')
  if (!node) {
    node = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('')
    await setMeta('node', node)
  }
  return node
}

let timer: ReturnType<typeof setTimeout> | undefined
let firstSync: Promise<boolean> | null = null

async function pendingAll(): Promise<number> {
  return (await db.outbox.count()) + (await db.moves.count())
}

/** Все движки по очереди: сначала личные записи (в них ключи групп), потом группы. */
async function syncAll(e: SyncEngine) {
  await e.sync()
  if (await keysChanged()) await refreshSpaces()
  for (const se of [...spaceEngines.values()]) {
    try {
      await se.sync()
    } catch (err) {
      // Группы нет или нас в ней больше нет — разобраться со списком групп, остальное не останавливать.
      if (err instanceof ApiError && err.status === 404) await refreshSpaces()
      else throw err
    }
  }
}

/** true — данные с сервера получены и своё отправлено. */
export async function syncNow(): Promise<boolean> {
  const e = engine
  if (!e) return false
  clearTimeout(timer)
  setState({ status: 'syncing' })
  try {
    await syncAll(e)
    setState({ status: 'idle', lastOk: Date.now(), pending: await pendingAll(), message: undefined })
    kickFiles() // вложения — следом: запись вложения уже на сервере, можно грузить файл
    return true
  } catch (err) {
    const offline = (err as { offline?: boolean }).offline
    const quota = (err as { code?: string }).code === 'quota'
    const message = quota ? (err as Error).message : undefined
    // О закончившемся месте — сказать сразу, один раз; дальше — в настройках.
    if (quota && state.message !== message) toast(message!, { tone: 'error' })
    setState({ status: offline ? 'offline' : 'error', pending: await pendingAll(), message })
    if (!offline) console.warn('синхронизация не удалась', err)
    return false
  }
}

// ---------- группы ----------

export type SpaceMember = { user_id: string; email: string; role: 'owner' | 'member'; joined_at: string }
export type SpaceInfo = { id: string; role: 'owner' | 'member'; head: number; members: SpaceMember[] }
type KeyRow = { recId: string; space: string; key: Uint8Array }

/** Ключи групп из личных записей (type space_key). */
async function spaceKeys(): Promise<KeyRow[]> {
  const rows = await db.objects.where('type').equals('space_key').toArray()
  return rows
    .filter((r) => !r.space && !r.data.deleted && typeof r.data.key === 'string' && typeof r.data.space_id === 'string')
    .map((r) => ({ recId: r.id, space: r.data.space_id as string, key: fromB64(r.data.key as string) }))
}

async function keysChanged(): Promise<boolean> {
  const keys = new Set((await spaceKeys()).map((k) => k.space))
  return keys.size !== spaceEngines.size || [...keys].some((k) => !spaceEngines.has(k))
}

function scopeNames() {
  const self = `user:${me?.userId ?? ''}`
  // Чужое личное — не наше; группа — наша (не состоим — объект уберёт чистка «чужих» групп ниже).
  return { self, resolve: (t: string) => (t === self ? '' : t.startsWith('space:') ? t.slice(6) : null) }
}

function startSpace(space: string, key: Uint8Array) {
  if (!engine || !me || spaceEngines.has(space)) return
  spaceEngines.set(space, new SyncEngine({ db, mk: key, transport: transportAt(`/spaces/${space}`), node: me.node, scope: space, hlc: engine.hlc, names: scopeNames() }))
}

/** Забыть группу на этом устройстве: её объекты, очередь и ключ (личная запись — на всех устройствах). */
export async function forgetSpace(space: string) {
  const se = spaceEngines.get(space)
  spaceEngines.delete(space)
  if (se) await se.drop()
  else if (engine) await new SyncEngine({ db, mk: new Uint8Array(32), transport, node: 'x', scope: space, hlc: engine.hlc }).drop()
  for (const k of await spaceKeys()) if (k.space === space) await save('space_key', k.recId, { deleted: true, key: null })
  const list = (await getMeta<SpaceInfo[]>('spaces')) ?? []
  await setMeta('spaces', list.filter((s) => s.id !== space))
}

let refreshing: Promise<void> | null = null
/** Сверить группы с сервером: запустить движки новых, забыть те, где нас больше нет. Без сети — по ключам. */
export function refreshSpaces(): Promise<void> {
  refreshing ??= (async () => {
    try {
      // Ключи — до запроса: группа, созданная во время запроса, уже есть на сервере (её ключ сохраняется после).
      const keys = await spaceKeys()
      let list: SpaceInfo[] | null = null
      try {
        list = await api<SpaceInfo[]>('GET', '/spaces')
        await setMeta('spaces', list)
      } catch (e) {
        if (!(e instanceof ApiError) || !e.offline) console.warn('список групп', e)
      }
      const member = list && new Set(list.map((s) => s.id))
      for (const k of keys) {
        if (member && !member.has(k.space)) await forgetSpace(k.space)
        else startSpace(k.space, k.key)
      }
      // Движок без ключа (ключ удалили на другом устройстве) — забыть. Ключи — свежие: группу могли
      // создать, пока шёл запрос, и её ключа нет в снимке выше.
      const known = new Set((await spaceKeys()).map((k) => k.space))
      for (const id of [...spaceEngines.keys()]) if (!known.has(id)) await forgetSpace(id)
      // Объекты групп, ключа которых у нас нет (увезли в группу, где нас нет), — убрать.
      const live = [...spaceEngines.keys()]
      const stray = await db.objects.where('space').noneOf(live.length ? live : ['-']).primaryKeys()
      if (stray.length) await db.objects.bulkDelete(stray)
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

/** Начать синхронизацию новой группы (создали или вступили) — с этим ключом. */
export async function addSpaceKey(space: string, key: Uint8Array) {
  const have = (await spaceKeys()).some((k) => k.space === space)
  if (!have) await save('space_key', newId(), { space_id: space, key: toB64(key) })
  startSpace(space, key)
}

/** Ключ группы на этом устройстве (для приглашения). */
export async function spaceKey(space: string): Promise<Uint8Array | undefined> {
  return (await spaceKeys()).find((k) => k.space === space)?.key
}

export function useSpaceInfo(): SpaceInfo[] | undefined {
  return useLiveQuery(async () => (await getMeta<SpaceInfo[]>('spaces')) ?? [], [])
}

function scheduleSync(ms = 400) {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), ms)
}

// ---------- «есть новое» ----------
let events: EventSource | null = null
let retryTimer: ReturnType<typeof setTimeout> | undefined
let retryMs = 3000

function openEvents() {
  if (!engine || events || document.visibilityState !== 'visible' || typeof EventSource === 'undefined') return
  const es = new EventSource('/api/v1/sync/events')
  events = es
  es.addEventListener('changed', (ev) => {
    retryMs = 3000
    if (!state.live) setState({ live: true })
    const { head, space } = JSON.parse((ev as MessageEvent<string>).data) as { head: number | null; space?: string }
    const e = space ? spaceEngines.get(space) : engine
    if (!e) {
      if (space) void refreshSpaces().then(() => scheduleSync(150))
      return
    }
    // Своя же отправка тоже присылает событие — тянем, только если на сервере правда новее.
    void e.lastSeq().then((seq) => (head === null || head > seq) && scheduleSync(150))
  })
  // Состав групп поменялся (вступили, исключили, группу удалили).
  es.addEventListener('spaces', () => void refreshSpaces().then(() => scheduleSync(150)))
  es.onerror = () => {
    if (state.live) setState({ live: false })
    // Обрыв — EventSource переподключится сам; отказ (нет входа, сервер недоступен) — мы, с паузой.
    if (es.readyState === EventSource.CLOSED && events === es) {
      events = null
      clearTimeout(retryTimer)
      retryTimer = setTimeout(openEvents, retryMs)
      retryMs = Math.min(retryMs * 2, 60_000)
    }
  }
}

function closeEvents() {
  clearTimeout(retryTimer)
  events?.close()
  events = null
  if (state.live) setState({ live: false })
}

let stopListeners: (() => void) | null = null
/** Номер запуска: stopSync во время асинхронного startSync отменяет его (StrictMode, быстрый выход). */
let generation = 0

/** Запустить синхронизацию для вошедшего пользователя. false — уже запущена или запуск отменён. */
export async function startSync(session: Session): Promise<boolean> {
  if (engine) return false
  const gen = ++generation
  await ready() // ключи групп разбираются сразу (libsodium грузит WebAssembly)
  const node = await deviceNode()
  if (gen !== generation || engine) return false
  me = { userId: session.userId, node }
  engine = new SyncEngine({ db, mk: session.mk, transport, node, names: scopeNames() })
  // Группы, ключи которых уже на устройстве, — сразу (работают и без сети); сверка с сервером — после первой синхронизации.
  for (const k of await spaceKeys()) startSpace(k.space, k.key)
  // В фоне поток закрываем (батарея, телефон его всё равно оборвёт), на экране — открываем и догоняем.
  const onVisible = () => {
    if (document.visibilityState === 'visible') {
      openEvents()
      scheduleSync(0)
    } else closeEvents()
  }
  const onOnline = () => {
    retryMs = 3000
    openEvents()
    scheduleSync(0)
  }
  const interval = setInterval(() => {
    if (document.visibilityState !== 'visible') return
    if (!state.live || Date.now() - (state.lastOk ?? 0) > 5 * 60_000) void syncNow()
  }, 30_000)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  stopListeners = () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', onOnline)
    clearInterval(interval)
    closeEvents()
  }
  firstSync = syncNow().then(async (ok) => {
    if (ok) await refreshSpaces().then(() => (spaceEngines.size ? syncNow() : true))
    return ok
  })
  openEvents()
  await firstSync
  return gen === generation
}

export function stopSync() {
  generation += 1
  stopListeners?.()
  stopListeners = null
  clearTimeout(timer)
  engine = null
  spaceEngines.clear()
  me = null
  firstSync = null
  setState({ status: 'idle', pending: 0, lastOk: undefined })
}

/** Первая синхронизация после входа прошла успешно? (Ждёт её завершения.) */
export async function firstSyncOk(): Promise<boolean> {
  return (await firstSync) ?? false
}

/** Где объект живёт: '' — личное, id группы; undefined — объекта нет на устройстве. */
async function spaceOfObj(id: unknown): Promise<string | undefined> {
  if (typeof id !== 'string' || !id) return undefined
  const row = await db.objects.get(id)
  return row ? (row.space ?? '') : undefined
}

/** Куда должен попасть объект после правки (SPEC.md 5.9): задача — туда же, где проект (подзадача — где
 *  родитель), операция — где её счёт (перевод с личного счёта на общий — в группу). undefined — не менять
 *  (новый объект — в личное). Объект, на который ссылаемся, ещё не пришёл на устройство — тоже не меняем. */
export async function spaceFor(type: string, patch: Record<string, unknown>, prev: ObjRow | undefined): Promise<string | undefined> {
  const field = (k: string) => (k in patch ? patch[k] : prev?.data[k])
  if (type === 'task') {
    const parent = field('parent_id')
    if (parent) return spaceOfObj(parent)
    if (!('project_id' in patch)) return prev ? undefined : ''
    return patch.project_id ? spaceOfObj(patch.project_id) : ''
  }
  if (type === 'txn') {
    if (!('account_id' in patch) && !('to_account_id' in patch)) return prev ? undefined : ''
    const a = await spaceOfObj(field('account_id'))
    const b = await spaceOfObj(field('to_account_id'))
    if (a === undefined && b === undefined) return undefined
    return a || b || ''
  }
  return undefined
}

/** Категория операции — из того же места, что и операция: личная категория в общей операции не видна
 *  другим. Есть там категория с тем же названием — берём её, нет — без категории. */
async function alignCategory(categoryId: unknown, space: string): Promise<string | null | undefined> {
  if (typeof categoryId !== 'string' || !categoryId) return undefined
  const cat = await db.objects.get(categoryId)
  if (!cat || (cat.space ?? '') === space) return undefined
  const same = (await db.objects.where('type').equals('category').toArray()).find(
    (c) => (c.space ?? '') === space && !c.data.deleted && c.data.kind === cat.data.kind && c.data.name === cat.data.name,
  )
  return same?.id ?? null
}

/** Сохранить правку. opts.space — явно положить в это место (новый проект или счёт группы, «сделать общим»). */
export async function save(type: string, id: string, patch: Record<string, unknown>, opts: { space?: string } = {}) {
  if (!engine) throw new Error('синхронизация не запущена')
  const prev = await db.objects.get(id)
  const space = opts.space ?? (await spaceFor(type, patch, prev))
  const target = space ?? prev?.space ?? ''
  const extra: Record<string, unknown> = {}
  if (type === 'txn') {
    const cat = await alignCategory('category_id' in patch ? patch.category_id : prev?.data.category_id, target)
    if (cat !== undefined) extra.category_id = cat
  }
  // В группе видно, кто добавил.
  if (!prev && target && me && (type === 'txn' || type === 'task')) extra.by = me.userId
  await engine.put(type, id, { ...patch, ...extra }, space)
  // Задача переехала — подзадачи с ней.
  if (type === 'task' && space !== undefined && (prev?.space ?? '') !== space) {
    const subs = (await db.objects.where('type').equals('task').toArray()).filter((t) => t.data.parent_id === id && (t.space ?? '') !== space)
    if (subs.length) await engine.putMany(subs.map((t) => ({ type: 'task', id: t.id, patch: {}, space })))
  }
  setState({ pending: await pendingAll() })
  scheduleSync()
}

/** Переложить проект со всеми задачами (и подзадачами) в группу или обратно в личное. */
export async function moveProject(projectId: string, space: string) {
  if (!engine) throw new Error('синхронизация не запущена')
  const tasks = await db.objects.where('type').equals('task').toArray()
  const top = new Set(tasks.filter((t) => t.data.project_id === projectId).map((t) => t.id))
  const all = tasks.filter((t) => top.has(t.id) || top.has(t.data.parent_id as string))
  await engine.putMany([{ type: 'project', id: projectId, patch: {}, space }, ...all.map((t) => ({ type: 'task', id: t.id, patch: {}, space }))])
  setState({ pending: await pendingAll() })
  scheduleSync()
}

/** Много записей разом (импорт): одна транзакция, одна перерисовка. */
export async function saveMany(items: { type: string; id: string; patch: Record<string, unknown> }[]) {
  if (!engine) throw new Error('синхронизация не запущена')
  await engine.putMany(items)
  setState({ pending: await pendingAll() })
  scheduleSync()
}

/** Удалить много разом (отмена импорта). */
export async function removeMany(ids: string[]) {
  if (!engine) throw new Error('синхронизация не запущена')
  const e = engine
  const rows = (await Promise.all(ids.map((id) => e.get(id)))).filter((r): r is ObjRow => !!r)
  await e.putMany(rows.map((r) => ({ type: r.type, id: r.id, patch: { deleted: true } })))
  setState({ pending: await pendingAll() })
  scheduleSync()
}

export async function removeObj(id: string) {
  if (!engine) throw new Error('синхронизация не запущена')
  await engine.remove(id)
  setState({ pending: await pendingAll() })
  scheduleSync()
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Время последней правки объекта (мс) — из самой поздней отметки часов его полей. */
export function updatedAt(o: ObjRow): number {
  const m = maxClock(o)
  return m ? Number(m.split(':')[0]) : 0
}

/** Живые объекты типа как плоские записи {id, ...поля, _updated}. undefined — пока читается база. */
/** _space — чей объект: '' — личный, иначе id группы. */
export function useObjects<T extends { id: string }>(type: string): (T & { _updated: number; _space: string })[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.objects.where('type').equals(type).toArray())
        .filter((o: ObjRow) => !o.data.deleted)
        .map((o) => ({ ...o.data, id: o.id, _updated: updatedAt(o), _space: o.space ?? '' }) as unknown as T & { _updated: number; _space: string }),
    [type],
  )
}

export function useObject<T extends { id: string }>(id: string): T | null | undefined {
  return useLiveQuery(async () => {
    const o = await db.objects.get(id)
    return o && !o.data.deleted ? ({ ...o.data, id: o.id } as unknown as T) : null
  }, [id])
}

export function newId(): string {
  // UUIDv7: время в начале — записи сортируются по созданию.
  const b = crypto.getRandomValues(new Uint8Array(16))
  const ms = Date.now()
  for (let i = 0; i < 6; i++) b[i] = Math.floor(ms / 2 ** (8 * (5 - i))) & 0xff
  b[6] = (b[6] & 0x0f) | 0x70
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
