// Синхронизация (SPEC.md 5.3). Каждый объект — отдельная зашифрованная запись на сервере.
//   Правка на устройстве: поля + отметки часов → объект в IndexedDB, id в очередь outbox.
//   Получение: всё после lastSeq; если по объекту есть свои неотправленные правки — слияние по полям.
//   Отправка: с base_seq; конфликт → сервер вернул свою версию → слияние → повтор.
// Сервер ничего не сливает и не видит данных — только шифротекст и номера версий.
//
// Места хранения (SPEC.md 5.9): личные записи (scope '') и группы (scope = id группы), у каждого свой
// ключ и своя лента на сервере — и свой движок. Локальная база общая: объект помнит, чей он (row.space).
// Переезд объекта (задача — в общий проект) = запись в новом месте + в старом метка «перенесён»
// {moved: 'space:<id>' | 'user:<id>'}: другие устройства по ней перекладывают объект или убирают его.
import { decryptRecord, encryptRecord } from '../crypto/keys'
import type { LocalDb, MoveRow, ObjRow } from '../db'
import { Hlc } from './hlc'
import { type Obj, applyPatch, maxClock, merge } from './merge'

export type PushItem = { id: string; base_seq: number; ciphertext: Uint8Array }
export type PushResult =
  | { status: 'ok'; id: string; seq: number }
  | { status: 'conflict'; id: string; seq: number; ciphertext: Uint8Array | null }
export type PullItem = { id: string; seq: number; ciphertext: Uint8Array }

export type Transport = {
  push(items: PushItem[]): Promise<{ results: PushResult[]; head: number }>
  pull(since: number, limit?: number): Promise<{ items: PullItem[]; last_seq: number; more: boolean }>
}

type Payload = { type: string; data: Record<string, unknown>; clock: Record<string, string> }

const PUSH_BATCH = 200
const PUSH_ROUNDS = 5

/** Куда переехал объект — в виде, понятном и другим участникам группы. */
export type MoveTarget = string
/** Адрес места: личное — 'user:<id>', группа — 'space:<id>'. resolve переводит его в локальный scope
 *  ('' — личное этого пользователя, id группы) или null — это место не наше (объект надо убрать). */
export type ScopeNames = { self: string; resolve(target: MoveTarget): string | null }

const norm = (space: string | undefined) => space || undefined
const scopeOf = (row: { space?: string }) => row.space ?? ''

export class SyncEngine {
  readonly db: LocalDb
  readonly scope: string
  readonly hlc: Hlc
  private readonly mk: Uint8Array
  private readonly transport: Transport
  private readonly pageSize: number
  private readonly names: ScopeNames
  private running: Promise<void> | null = null
  private again = false

  constructor(o: {
    db: LocalDb
    mk: Uint8Array
    transport: Transport
    node: string
    now?: () => number
    pageSize?: number
    /** Группа, которую синхронизирует движок; нет — личные записи. */
    scope?: string
    /** Общие часы устройства (движки групп берут часы личного). */
    hlc?: Hlc
    names?: ScopeNames
  }) {
    this.db = o.db
    this.mk = o.mk
    this.transport = o.transport
    this.scope = o.scope ?? ''
    this.hlc = o.hlc ?? new Hlc(o.node, o.now)
    this.pageSize = o.pageSize ?? 500
    this.names = o.names ?? { self: 'user:self', resolve: (t) => (t === 'user:self' ? '' : t.startsWith('space:') ? t.slice(6) : null) }
  }

  /** Адрес места для метки «перенесён». */
  target(scope: string): MoveTarget {
    return scope ? `space:${scope}` : this.names.self
  }

  // ---------- локальные правки ----------

  /** Создать или изменить объект. Поля со значением undefined не трогаются.
   *  space: где объект живёт ('' — личное, id группы); не указано — там же, где был (новый — личный). */
  async put(type: string, id: string, patch: Record<string, unknown>, space?: string): Promise<void> {
    await this.putMany([{ type, id, patch, space }])
  }

  /** Много правок одной транзакцией: импорт тысяч записей не перерисовывает экраны на каждую (QA 2026-12-05, №8). */
  async putMany(items: { type: string; id: string; patch: Record<string, unknown>; space?: string }[]): Promise<void> {
    if (!items.length) return
    await this.db.transaction('rw', this.db.objects, this.db.outbox, this.db.moves, async () => {
      const prevs = await this.db.objects.bulkGet(items.map((x) => x.id))
      const now = new Map<string, ObjRow>()
      for (const [i, { type, id, patch, space }] of items.entries()) {
        const prev = now.get(id) ?? prevs[i]
        if (prev && prev.type !== type) throw new Error(`объект ${id} — ${prev.type}, а не ${type}`)
        const obj = applyPatch(prev, { id, type }, patch, this.hlc)
        const from = prev ? scopeOf(prev) : ''
        const to = space ?? from
        let seq = prev?.seq ?? 0
        if (prev && to !== from) {
          // Переезд. В старом месте объект уже был на сервере — оставить там метку.
          if (prev.seq > 0) await this.db.moves.put({ key: `${from}|${id}`, id, type, from, to, seq: prev.seq })
          // Возвращается туда, откуда ещё не ушёл (метка не отправлена) — метка не нужна, версия прежняя.
          const back = await this.db.moves.get(`${to}|${id}`)
          if (back) await this.db.moves.delete(back.key)
          seq = back?.seq ?? 0
        }
        now.set(id, { ...obj, seq, rev: (prev?.rev ?? 0) + 1, space: norm(to) })
      }
      const last = [...now.values()]
      await this.db.objects.bulkPut(last)
      await this.db.outbox.bulkPut(last.map((r) => ({ id: r.id, rev: r.rev, space: r.space })))
    })
  }

  async remove(id: string): Promise<void> {
    const prev = await this.db.objects.get(id)
    if (prev) await this.put(prev.type, id, { deleted: true })
  }

  get(id: string): Promise<ObjRow | undefined> {
    return this.db.objects.get(id)
  }

  /** Живые (не удалённые) объекты типа. */
  async list(type: string): Promise<ObjRow[]> {
    return (await this.db.objects.where('type').equals(type).toArray()).filter((o) => !o.data.deleted)
  }

  private get seqKey() {
    return this.scope ? `lastSeq:${this.scope}` : 'lastSeq'
  }

  /** До какой версии сервера устройство уже всё получило. */
  async lastSeq(): Promise<number> {
    return ((await this.db.meta.get(this.seqKey))?.value as number | undefined) ?? 0
  }

  /** Неотправленное этого места: правки и метки переездов. */
  async pending(): Promise<number> {
    const mine = (r: { space?: string }) => scopeOf(r) === this.scope
    const moves = await this.db.moves.filter((m) => m.from === this.scope).count()
    return (await this.db.outbox.filter(mine).count()) + moves
  }

  /** Забыть место целиком (вышли из группы, исключили): объекты, очередь, метки, номер версии. */
  async drop(): Promise<void> {
    if (!this.scope) throw new Error('личные данные так не стираются')
    await this.db.transaction('rw', [this.db.objects, this.db.outbox, this.db.moves, this.db.meta], async () => {
      await this.db.objects.where('space').equals(this.scope).delete()
      await this.db.outbox.filter((r) => r.space === this.scope).delete()
      await this.db.moves.filter((m) => m.from === this.scope).delete()
      await this.db.meta.delete(this.seqKey)
    })
  }

  // ---------- обмен с сервером ----------

  /** Получить новое и отправить своё. Параллельные вызовы склеиваются в один проход + ещё один. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true
      return this.running
    }
    this.running = (async () => {
      try {
        do {
          this.again = false
          await this.pull()
          await this.push()
        } while (this.again)
      } finally {
        this.running = null
      }
    })()
    return this.running
  }

  private open(id: string, ciphertext: Uint8Array): Obj | null {
    try {
      const p = decryptRecord<Payload>(this.mk, id, ciphertext)
      const obj = { id, type: p.type, data: p.data, clock: p.clock }
      const m = maxClock(obj)
      if (m) this.hlc.receive(m)
      return obj
    } catch {
      // Не наш ключ или повреждено — пропускаем, чтобы одна запись не остановила всё.
      console.warn('запись не расшифровалась, пропускаю', id)
      return null
    }
  }

  /** Метка «перенесён» пришла для объекта, который у нас ещё здесь: переложить туда, куда он уехал
   *  (версии там ещё нет — seq 0, её принесёт тот движок), или убрать, если то место не наше. */
  private async followMove(local: ObjRow, moved: MoveTarget) {
    const dest = this.names.resolve(moved)
    if (dest === null) {
      await this.db.objects.delete(local.id)
      await this.db.outbox.delete(local.id)
      return
    }
    await this.db.objects.put({ ...local, seq: 0, space: norm(dest) })
    const q = await this.db.outbox.get(local.id)
    if (q) await this.db.outbox.put({ ...q, space: norm(dest) })
  }

  private async pull() {
    let since = await this.lastSeq()
    for (;;) {
      const page = await this.transport.pull(since, this.pageSize)
      const opened = page.items.map((it) => ({ it, remote: this.open(it.id, it.ciphertext) }))
      await this.db.transaction('rw', [this.db.objects, this.db.outbox, this.db.meta, this.db.moves], async () => {
        for (const { it, remote } of opened) {
          if (!remote) continue
          const local = await this.db.objects.get(it.id)
          const moved = remote.data.moved as MoveTarget | undefined
          if (moved !== undefined) {
            if (local && scopeOf(local) === this.scope) await this.followMove(local, moved)
            continue
          }
          if (!local) {
            await this.db.objects.put({ ...remote, seq: it.seq, rev: 0, space: norm(this.scope) })
            continue
          }
          if (local.type !== remote.type) continue
          const dirty = await this.db.outbox.get(it.id)
          if (scopeOf(local) !== this.scope) {
            // Объект переехал сюда с другого места (другим устройством или участником). Если это мы
            // увезли его отсюда и метка ещё не отправлена — это старая версия, не трогаем.
            if (await this.db.moves.get(`${this.scope}|${it.id}`)) continue
            const next = dirty ? merge(local, remote) : remote
            await this.db.objects.put({ ...next, seq: it.seq, rev: local.rev, space: norm(this.scope) })
            if (dirty) await this.db.outbox.put({ ...dirty, space: norm(this.scope) })
            continue
          }
          if (local.seq >= it.seq) continue // уже есть эта версия или новее
          const next = dirty ? merge(local, remote) : remote
          await this.db.objects.put({ ...next, seq: it.seq, rev: local.rev, space: local.space })
        }
        await this.db.meta.put({ key: this.seqKey, value: page.last_seq })
      })
      since = page.last_seq
      if (!page.more) break
    }
  }

  private stub(m: MoveRow): Uint8Array {
    const payload: Payload = { type: m.type, data: { moved: this.target(m.to) }, clock: { moved: this.hlc.tick() } }
    return encryptRecord(this.mk, m.id, payload)
  }

  private async push() {
    for (let round = 0; round < PUSH_ROUNDS; round++) {
      const queue = await this.db.outbox.filter((r) => scopeOf(r) === this.scope).limit(PUSH_BATCH).toArray()
      const moves = await this.db.moves.filter((m) => m.from === this.scope).limit(PUSH_BATCH).toArray()
      if (!queue.length && !moves.length) return
      const sent = new Map<string, number>()
      const items: PushItem[] = []
      for (const q of queue) {
        const row = await this.db.objects.get(q.id)
        if (!row || scopeOf(row) !== this.scope) {
          // Объекта нет или он уже в другом месте — запись очереди устарела.
          if (!row) await this.db.outbox.delete(q.id)
          continue
        }
        sent.set(row.id, row.rev)
        const payload: Payload = { type: row.type, data: row.data, clock: row.clock }
        items.push({ id: row.id, base_seq: row.seq, ciphertext: encryptRecord(this.mk, row.id, payload) })
      }
      const moveById = new Map<string, MoveRow>()
      for (const m of moves) {
        if (sent.has(m.id)) continue
        moveById.set(m.id, m)
        items.push({ id: m.id, base_seq: m.seq, ciphertext: this.stub(m) })
      }
      if (!items.length) return
      const { results } = await this.transport.push(items)
      const conflicts = results.filter((r) => r.status === 'conflict')
      const opened = new Map(conflicts.map((r) => [r.id, r.ciphertext ? this.open(r.id, r.ciphertext) : null]))
      await this.db.transaction('rw', [this.db.objects, this.db.outbox, this.db.moves], async () => {
        for (const r of results) {
          const m = moveById.get(r.id)
          if (m) {
            // Метка «перенесён»: дошла — забыть; конфликт — перезаписать поверх свежей версии.
            const remote = opened.get(r.id)
            if (r.status === 'ok' || remote?.data.moved !== undefined) await this.db.moves.delete(m.key)
            else await this.db.moves.put({ ...m, seq: r.seq })
            continue
          }
          const row = await this.db.objects.get(r.id)
          if (!row || scopeOf(row) !== this.scope) continue
          if (r.status === 'ok') {
            await this.db.objects.put({ ...row, seq: r.seq })
            const q = await this.db.outbox.get(r.id)
            if (q && q.rev === sent.get(r.id)) await this.db.outbox.delete(r.id) // правили во время отправки — уйдёт следующим кругом
            continue
          }
          const remote = opened.get(r.id)
          const moved = remote?.data.moved as MoveTarget | undefined
          if (moved !== undefined) {
            // Пока мы правили, объект увезли в другое место.
            await this.followMove(row, moved)
            continue
          }
          const next = remote && remote.type === row.type ? merge(row, remote) : row
          // Запись пропала с сервера (seq 0) — отправим как новую.
          await this.db.objects.put({ ...next, seq: r.seq, rev: row.rev, space: row.space })
        }
      })
    }
  }
}
