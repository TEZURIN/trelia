// Перевод между счетами; если валюты разные — сколько пришло на второй счёт (курс считается сам).
import { useState } from 'react'
import { ArrowDown } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { Field } from '../components/fields'
import { newId, save } from '../store'
import { toast } from '../toast'
import { parseTyped } from './calc'
import { currencyDigits, currencySymbol, formatMoney, formatPlain } from './currency'
import { convertMinor, rateOf } from './fx'
import { useFx } from './fxStore'
import type { Account } from './stats'
import { todayIso } from './stats'

export function TransferSheet({ open, onClose, accounts }: { open: boolean; onClose: () => void; accounts: Account[] }) {
  return (
    <Sheet open={open} onClose={onClose} title="Перевод">
      {open && <TransferForm onDone={onClose} accounts={accounts.filter((a) => !a.archived)} />}
    </Sheet>
  )
}

function TransferForm({ onDone, accounts }: { onDone: () => void; accounts: Account[] }) {
  const [from, setFrom] = useState(accounts[0]?.id)
  const [to, setTo] = useState(accounts[1]?.id)
  const [amount, setAmount] = useState('')
  const [toAmount, setToAmount] = useState('')
  const [error, setError] = useState('')
  const a = accounts.find((x) => x.id === from)
  const b = accounts.find((x) => x.id === to)
  const cross = !!a && !!b && a.currency !== b.currency
  const parse = (s: string, cur: string) => parseTyped(s, currencyDigits(cur))
  // Сколько придёт по курсу — подсказка и значение по умолчанию; банк мог посчитать иначе.
  const fx = useFx()
  const rate = cross ? rateOf(a!.currency, b!.currency, fx) : null
  const v0 = a ? parse(amount, a.currency) : null
  const estimate = cross && rate && v0 ? convertMinor(v0, a!.currency, b!.currency, rate) : null

  if (accounts.length < 2) return <p className="muted">Для перевода нужно хотя бы два счёта.</p>

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!a || !b || a.id === b.id) return setError('Выберите два разных счёта.')
    const v = parse(amount, a.currency)
    const w = cross ? (toAmount.trim() ? parse(toAmount, b.currency) : estimate) : v
    if (!v || !w || v < 0 || w < 0) return setError(amount.trim() ? 'Сумма — число, например 1500 или 1 500,50.' : 'Введите сумму.')
    const id = newId()
    await save('txn', id, { kind: 'transfer', amount: v, currency: a.currency, account_id: a.id, to_account_id: b.id, to_amount: w, date: todayIso() })
    onDone()
    toast(`Перевод ${formatMoney(v, a.currency)}: ${a.name} → ${b.name}`)
  }

  const select = (value: string | undefined, set: (v: string) => void, label: string) => (
    <label className="field">
      <span>{label}</span>
      <select className="select" value={value} onChange={(e) => set(e.target.value)}>
        {accounts.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name} · {x.currency}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <form className="stack" onSubmit={submit}>
      {select(from, setFrom, 'Откуда')}
      <ArrowDown size={20} className="faint transfer-arrow" aria-hidden />
      {select(to, setTo, 'Куда')}
      <Field label={`Сумма, ${a ? currencySymbol(a.currency) : ''}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      {cross && b && <Field label={`Пришло, ${currencySymbol(b.currency)}`} inputMode="decimal" value={toAmount} onChange={(e) => setToAmount(e.target.value)} placeholder={estimate ? formatPlain(estimate, b.currency) : '0'} hint={estimate ? 'Пусто — по курсу. Если банк посчитал иначе, впишите, сколько пришло.' : 'Курс посчитается из двух сумм.'} />}
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-block">Перевести</button>
    </form>
  )
}
