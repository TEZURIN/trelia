// Отметка задачи. Повторяющаяся переезжает на следующий срок; платёж сразу пишет расход или доход (SPEC.md 2.4.2).
// В уведомлении «Отменить» возвращает и задачу, и деньги.
import { db } from '../db'
import { budgetNotice } from '../money/budgets'
import { formatMoney } from '../money/currency'
import { convertMinor, rateFields, rateOf } from '../money/fx'
import { loadFx } from '../money/fxStore'
import { SETTINGS_ID } from '../money/palette'
import type { Account } from '../money/stats'
import { todayIso } from '../money/stats'
import { titleKey } from '../notes/links'
import { syncChecklist } from '../notes/model'
import { newId, removeObj, save } from '../store'
import { toast } from '../toast'
import type { Task } from './lists'
import { completeRecurring } from './recur'

async function accountFor(task: Task): Promise<Account | undefined> {
  const all = (await db.objects.where('type').equals('account').toArray()).filter((o) => !o.data.deleted && !o.data.archived)
  // Счёт не выбран — из того же места, что и платёж: общий платёж — с общего счёта (SPEC.md 5.9).
  const scope = (await db.objects.get(task.id))?.space ?? ''
  const near = all.filter((o) => (o.space ?? '') === scope)
  const pick = all.find((o) => o.id === task.account_id) ?? near.find((o) => o.data.currency === task.currency) ?? near[0] ?? all[0]
  return pick ? ({ ...pick.data, id: pick.id } as Account) : undefined
}

const mainCurrency = async () => ((await db.objects.get(SETTINGS_ID))?.data.main_currency as string | undefined) ?? 'RUB'

export async function completeTask(task: Task): Promise<void> {
  const today = todayIso()
  const before = { due_date: task.due_date ?? null, paid: task.paid ?? 0, done_at: null }
  let txnId: string | null = null
  let money = ''

  if (task.amount) {
    const acc = await accountFor(task)
    const fx = await loadFx()
    // Платёж в другой валюте, чем счёт (10 $ с рублёвого) — по курсу на сегодня; курса нет — расход не пишем.
    const cur = task.currency ?? acc?.currency
    const rate = acc && cur && cur !== acc.currency ? rateOf(cur, acc.currency, fx) : 1
    if (acc && rate === null) {
      toast(`Нет курса ${cur} — запишите расход вручную`, { tone: 'error' })
    } else if (acc && rate !== null) {
      const amount = cur && cur !== acc.currency ? convertMinor(task.amount, cur, acc.currency, rate) : task.amount
      txnId = newId()
      await save('txn', txnId, {
        kind: task.pay_kind ?? 'expense',
        amount,
        currency: acc.currency,
        account_id: acc.id,
        category_id: task.category_id,
        date: today,
        comment: cur && cur !== acc.currency ? `${task.title} (${formatMoney(task.amount, cur)})` : task.title,
        tags: task.tags ?? [],
        task_id: task.id,
        ...rateFields(acc.currency, await mainCurrency(), fx),
      })
      money = formatMoney(amount, acc.currency)
    }
  }

  // Повторяющаяся задача не закрывается (переезжает на следующий срок) — галочку в заметке не ставим.
  let closed = true
  if (task.recurrence && task.due_date) {
    const r = completeRecurring({ due_date: task.due_date, recurrence: task.recurrence, amount: task.amount, end: task.end, paid: task.paid }, today)
    closed = r.finished
    await save('task', task.id, r.finished ? { done_at: new Date().toISOString(), paid: r.paid } : { due_date: r.next, paid: r.paid })
  } else {
    await save('task', task.id, { done_at: new Date().toISOString(), ...(task.amount ? { paid: (task.paid ?? 0) + 1 } : {}) })
  }
  // Задача из чек-листа заметки — пункт «- [ ] [[Задача]]» отмечается (SPEC.md 2.2).
  if (closed) await syncChecklist(task.title, true)

  const undo = async () => {
    await save('task', task.id, before)
    if (txnId) await removeObj(txnId)
    if (closed) await syncChecklist(task.title, false)
  }
  const note = txnId ? await budgetNotice(txnId) : null
  toast(money ? `Записан ${task.pay_kind === 'income' ? 'доход' : 'расход'} ${money}${note ? ` · ${note}` : ''}` : task.recurrence ? 'Готово, следующий раз — по расписанию' : 'Готово', { action: { label: 'Отменить', onClick: () => void undo() } })
}

/**
 * Галочку у пункта-задачи поставили или сняли в заметке — выполнить или вернуть задачу (SPEC.md 2.2).
 * Уже в нужном состоянии — ничего (галочку могла поставить сама задача). Повторяющаяся задача переезжает
 * на следующий срок, а пункт снова становится открытым — к следующему разу.
 */
export async function applyNoteChecks(changes: { title: string; done: boolean }[]): Promise<void> {
  if (!changes.length) return
  const tasks = (await db.objects.where('type').equals('task').toArray()).filter((o) => !o.data.deleted).map((o) => ({ ...o.data, id: o.id }) as Task)
  for (const c of changes) {
    const same = tasks.filter((t) => titleKey(t.title) === titleKey(c.title))
    const task = same.find((t) => !t.done_at === c.done)
    if (!task) continue
    if (!c.done) {
      await reopenTask(task)
      toast(`Задача «${task.title}» снова открыта`)
      continue
    }
    await completeTask(task)
    if (task.recurrence && task.due_date) {
      const after = await db.objects.get(task.id)
      if (after && !after.data.done_at) await syncChecklist(task.title, false)
    }
  }
}

export async function reopenTask(task: Task): Promise<void> {
  await save('task', task.id, { done_at: null })
  await syncChecklist(task.title, false)
}
