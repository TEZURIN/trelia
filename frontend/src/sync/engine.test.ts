import { beforeAll, describe, expect, it } from 'vitest'

import { LocalDb } from '../db'
import { ready } from '../crypto/keys'
import sodium from 'libsodium-wrappers-sumo'
import { SyncEngine, type Transport } from './engine'

/** Сервер в памяти по правилам backend/src/api/sync.rs: base_seq, конфликты, растущий seq. */
class FakeServer {
  head = 0
  records = new Map<string, { seq: number; ciphertext: Uint8Array }>()
  pushes = 0
  /** Вызывается перед обработкой пачки — чтобы вклиниться «другим устройством». */
  beforePush?: () => Promise<void>

  transport(): Transport {
    return {
      push: async (items) => {
        this.pushes += 1
        await this.beforePush?.()
        const results = items.map((it) => {
          const cur = this.records.get(it.id)
          if (cur && cur.seq !== it.base_seq) return { status: 'conflict' as const, id: it.id, seq: cur.seq, ciphertext: cur.ciphertext }
          if (!cur && it.base_seq !== 0) return { status: 'conflict' as const, id: it.id, seq: 0, ciphertext: null }
          this.head += 1
          this.records.set(it.id, { seq: this.head, ciphertext: it.ciphertext })
          return { status: 'ok' as const, id: it.id, seq: this.head }
        })
        return { results, head: this.head }
      },
      pull: async (since, limit = 500) => {
        const all = [...this.records.entries()]
          .map(([id, r]) => ({ id, ...r }))
          .filter((r) => r.seq > since)
          .sort((a, b) => a.seq - b.seq)
        const items = all.slice(0, limit)
        return { items, last_seq: items.at(-1)?.seq ?? since, more: items.length === limit }
      },
    }
  }
}

let mk: Uint8Array
let dbn = 0
beforeAll(async () => {
  await ready()
  mk = sodium.randombytes_buf(32)
})

function device(server: FakeServer, node: string, opts: { pageSize?: number; now?: () => number } = {}) {
  const db = new LocalDb(`test-${++dbn}`)
  return new SyncEngine({ db, mk, transport: server.transport(), node, now: opts.now, pageSize: opts.pageSize })
}

const ID = (n: number) => `01938a7e-0000-7000-8000-${String(n).padStart(12, '0')}`

describe('синхронизация', () => {
  it('запись с одного устройства появляется на другом', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    const laptop = device(server, 'laptop')
    await phone.put('account', ID(1), { name: 'Наличные', currency: 'RUB' })
    expect(await phone.pending()).toBe(1)
    await phone.sync()
    expect(await phone.pending()).toBe(0)
    await laptop.sync()
    expect((await laptop.get(ID(1)))?.data).toEqual({ name: 'Наличные', currency: 'RUB' })
  })

  it('много записей одной транзакцией (импорт) — как по одной, повтор id сливается', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    const laptop = device(server, 'laptop')
    await phone.put('txn', ID(2), { amount: 1, comment: 'старое' })
    await phone.putMany([
      ...Array.from({ length: 300 }, (_, i) => ({ type: 'txn', id: ID(100 + i), patch: { amount: i } })),
      { type: 'txn', id: ID(2), patch: { amount: 5 } },
      { type: 'txn', id: ID(100), patch: { comment: 'вторая правка в той же пачке' } },
    ])
    expect(await phone.pending()).toBe(301)
    await phone.sync()
    await laptop.sync()
    expect((await laptop.get(ID(2)))?.data).toEqual({ amount: 5, comment: 'старое' })
    expect((await laptop.get(ID(100)))?.data).toEqual({ amount: 0, comment: 'вторая правка в той же пачке' })
    expect((await laptop.list('txn')).length).toBe(301)
    await expect(phone.putMany([{ type: 'task', id: ID(2), patch: {} }])).rejects.toThrow('а не task')
  })

  it('правки разных полей на двух устройствах сливаются, оба приходят к одному', async () => {
    const server = new FakeServer()
    let t = 1_000
    const now = () => t
    const phone = device(server, 'phone', { now })
    const laptop = device(server, 'laptop', { now })
    await phone.put('account', ID(1), { name: 'Карта', currency: 'RUB' })
    await phone.sync()
    await laptop.sync()

    t = 2_000
    await phone.put('account', ID(1), { name: 'Карта Сбер' })
    t = 3_000
    await laptop.put('account', ID(1), { archived: true })
    await laptop.sync() // ушло первым
    await phone.sync() // конфликт → слияние → повтор
    await laptop.sync()

    const want = { name: 'Карта Сбер', currency: 'RUB', archived: true }
    expect((await phone.get(ID(1)))?.data).toEqual(want)
    expect((await laptop.get(ID(1)))?.data).toEqual(want)
    expect(await phone.pending()).toBe(0)
  })

  it('одно и то же поле: побеждает более поздняя правка, даже если она пришла раньше', async () => {
    const server = new FakeServer()
    let t = 1_000
    const now = () => t
    const phone = device(server, 'phone', { now })
    const laptop = device(server, 'laptop', { now })
    await phone.put('txn', ID(2), { amount: 100 })
    await phone.sync()
    await laptop.sync()

    t = 5_000
    await phone.put('txn', ID(2), { amount: 300 }) // позже, но отправится вторым
    t = 4_000
    await laptop.put('txn', ID(2), { amount: 200 })
    await laptop.sync()
    await phone.sync()
    await laptop.sync()
    expect((await laptop.get(ID(2)))?.data.amount).toBe(300)
    expect((await phone.get(ID(2)))?.data.amount).toBe(300)
  })

  it('удаление доходит до других устройств', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    const laptop = device(server, 'laptop')
    await phone.put('note', ID(3), { title: 'Черновик' })
    await phone.sync()
    await laptop.sync()
    await laptop.remove(ID(3))
    await laptop.sync()
    await phone.sync()
    expect((await phone.get(ID(3)))?.data.deleted).toBe(true)
    expect(await phone.list('note')).toEqual([])
  })

  it('правка во время отправки не теряется', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    await phone.put('note', ID(4), { title: 'Раз' })
    server.beforePush = async () => {
      server.beforePush = undefined
      await phone.put('note', ID(4), { title: 'Два' }) // пользователь печатает, пока идёт запрос
    }
    await phone.sync() // первая версия ушла, вторая дошла следующим кругом того же прохода
    expect(server.pushes).toBe(2)
    expect(await phone.pending()).toBe(0)
    const laptop = device(server, 'laptop')
    await laptop.sync()
    expect((await laptop.get(ID(4)))?.data.title).toBe('Два')
  })

  it('длинную историю забирает частями и ничего не теряет', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    for (let i = 1; i <= 7; i++) await phone.put('txn', ID(100 + i), { amount: i })
    await phone.sync()
    const laptop = device(server, 'laptop', { pageSize: 3 })
    await laptop.sync()
    expect((await laptop.list('txn')).map((o) => o.data.amount).sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('запись пропала с сервера — отправляется заново как новая', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    await phone.put('note', ID(5), { title: 'Есть' })
    await phone.sync()
    server.records.delete(ID(5))
    await phone.put('note', ID(5), { title: 'Всё ещё есть' })
    await phone.sync()
    expect(await phone.pending()).toBe(0)
    const laptop = device(server, 'laptop')
    await laptop.sync()
    expect((await laptop.get(ID(5)))?.data.title).toBe('Всё ещё есть')
  })

  it('чужой ключ: запись не расшифровывается — синхронизация не падает и не портит данные', async () => {
    const server = new FakeServer()
    const phone = device(server, 'phone')
    await phone.put('note', ID(6), { title: 'Своё' })
    await phone.sync()
    server.head += 1
    server.records.set(ID(7), { seq: server.head, ciphertext: Uint8Array.of(1, ...new Uint8Array(60)) })
    const laptop = device(server, 'laptop')
    await laptop.sync()
    expect((await laptop.get(ID(6)))?.data.title).toBe('Своё')
    expect(await laptop.get(ID(7))).toBeUndefined()
  })
})

describe('группы: личное и общее на одном устройстве', () => {
  const S = '01938a7e-0000-7000-8000-00000000aaaa'
  let spaceKey: Uint8Array
  beforeAll(() => {
    spaceKey = sodium.randombytes_buf(32)
  })

  /** Устройство пользователя: движок личных записей и движок группы S над одной локальной базой. */
  function member(user: string, own: FakeServer, shared: FakeServer, node: string) {
    const db = new LocalDb(`test-${++dbn}`)
    const names = { self: `user:${user}`, resolve: (t: string) => (t === `user:${user}` ? '' : t === `space:${S}` ? S : null) }
    const personal = new SyncEngine({ db, mk: sodium.randombytes_buf(32), transport: own.transport(), node, names })
    const group = new SyncEngine({ db, mk: spaceKey, transport: shared.transport(), node, names, scope: S, hlc: personal.hlc })
    return { db, personal, group, both: async () => { await personal.sync(); await group.sync() } }
  }

  it('задача переезжает в общий проект: участник видит, второе устройство перекладывает, метка в личном', async () => {
    const annaSrv = new FakeServer()
    const groupSrv = new FakeServer()
    // Личный ключ у устройств Анны общий — копируем из первого.
    const a1 = member('anna', annaSrv, groupSrv, 'a1')
    const a2db = new LocalDb(`test-${++dbn}`)
    const names = { self: 'user:anna', resolve: (t: string) => (t === 'user:anna' ? '' : t === `space:${S}` ? S : null) }
    const mkA = (a1.personal as unknown as { mk: Uint8Array }).mk
    const a2 = {
      personal: new SyncEngine({ db: a2db, mk: mkA, transport: annaSrv.transport(), node: 'a2', names }),
      group: null as unknown as SyncEngine,
    }
    a2.group = new SyncEngine({ db: a2db, mk: spaceKey, transport: groupSrv.transport(), node: 'a2', names, scope: S, hlc: a2.personal.hlc })
    const boris = member('boris', new FakeServer(), groupSrv, 'b1')

    await a1.personal.put('task', ID(1), { title: 'Молоко' })
    await a1.both()
    await a2.personal.sync()
    expect((await a2.personal.get(ID(1)))?.space).toBeUndefined()

    await a1.personal.put('task', ID(1), { project_id: ID(9) }, S)
    expect(await a1.personal.pending()).toBe(1) // метка «перенесён» в личном
    expect(await a1.group.pending()).toBe(1) // сама задача — в группе
    await a1.both()
    expect(await a1.personal.pending()).toBe(0)
    expect(await a1.group.pending()).toBe(0)
    const stub = [...annaSrv.records.values()][0]
    expect(stub.seq).toBe(2)

    await boris.group.sync()
    const b = await boris.group.get(ID(1))
    expect(b?.data).toMatchObject({ title: 'Молоко', project_id: ID(9) })
    expect(b?.space).toBe(S)

    // Второе устройство Анны: сначала метка (перекладывает, ждёт версию группы), потом группа.
    await a2.personal.sync()
    expect((await a2.personal.get(ID(1)))?.space).toBe(S)
    await a2.group.sync()
    expect((await a2.group.get(ID(1)))?.data).toMatchObject({ project_id: ID(9) })
    expect(await a2.group.pending()).toBe(0)

    // Борис правит — Анна видит.
    await boris.group.put('task', ID(1), { done_at: 'x' })
    await boris.group.sync()
    await a1.group.sync()
    expect((await a1.group.get(ID(1)))?.data.done_at).toBe('x')
  })

  it('участник забирает задачу себе — у остальных она исчезает; правка «вдогонку» не возвращает её', async () => {
    const groupSrv = new FakeServer()
    const anna = member('anna', new FakeServer(), groupSrv, 'a1')
    const boris = member('boris', new FakeServer(), groupSrv, 'b1')
    await anna.group.put('task', ID(2), { title: 'Общая' }, S)
    await anna.both()
    await boris.group.sync()

    // Анна правит, пока Борис увозит задачу в личное.
    await anna.group.put('task', ID(2), { title: 'Общая!' })
    await boris.group.put('task', ID(2), { project_id: null }, '')
    await boris.both()
    expect((await boris.personal.get(ID(2)))?.space).toBeUndefined()

    await anna.both() // конфликт с меткой → у Анны задачи больше нет
    expect(await anna.personal.get(ID(2))).toBeUndefined()
    expect(await anna.group.pending()).toBe(0)
  })

  it('туда и обратно до отправки — метки нет, версия прежняя', async () => {
    const own = new FakeServer()
    const groupSrv = new FakeServer()
    const a = member('anna', own, groupSrv, 'a1')
    await a.personal.put('task', ID(3), { title: 'X' })
    await a.both()
    await a.personal.put('task', ID(3), { title: 'Y' }, S)
    await a.personal.put('task', ID(3), { title: 'Z' }, '')
    expect(await a.personal.pending()).toBe(1)
    expect(await a.group.pending()).toBe(0)
    await a.both()
    expect(own.records.get(ID(3))?.seq).toBe(2) // обычная правка поверх версии 1, без конфликта
    expect(groupSrv.records.size).toBe(0)
  })

  it('выход из группы стирает её данные с устройства, личное остаётся', async () => {
    const a = member('anna', new FakeServer(), new FakeServer(), 'a1')
    await a.personal.put('task', ID(4), { title: 'Своя' })
    await a.group.put('task', ID(5), { title: 'Общая' }, S)
    await a.both()
    await a.group.drop()
    expect(await a.personal.get(ID(4))).toBeDefined()
    expect(await a.personal.get(ID(5))).toBeUndefined()
    expect(await a.group.lastSeq()).toBe(0)
  })
})
