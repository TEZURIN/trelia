// Счёт: название, валюта, вид, начальный остаток. Удаление — только если по счёту нет операций,
// иначе — в архив (баланс и история сохраняются).
import { useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { Field } from '../components/fields'
import { newId, removeObj, save } from '../store'
import { toast } from '../toast'
import { parseTyped } from './calc'
import { CurrencyPicker } from './CurrencyPicker'
import { currencyDigits, currencySymbol, formatMoney, formatPlain } from './currency'
import { type Capitalization, depositTerms, estimateDeposit } from './deposit'
import { type Account, type AccountKind, todayIso } from './stats'

const KINDS: [AccountKind, string][] = [
  ['card', 'Карта'],
  ['cash', 'Наличные'],
  ['deposit', 'Вклад'],
  ['other', 'Другое'],
]

/** space — в какое место положить новый счёт ('' — личное, id группы). */
export type AccountDraft = { account?: Account; space?: string }

export function AccountSheet({ draft, onClose, currencies, mainCurrency, usedIds, count, balances }: { draft: AccountDraft | null; onClose: () => void; currencies: string[]; mainCurrency: string; usedIds: Set<string>; count: number; balances: Map<string, number> }) {
  return (
    <Sheet open={!!draft} onClose={onClose} title={draft?.account ? 'Счёт' : 'Новый счёт'}>
      {draft && <AccountForm key={draft.account?.id ?? 'new'} account={draft.account} space={draft.space ?? ''} onDone={onClose} currencies={currencies} mainCurrency={mainCurrency} used={!!draft.account && usedIds.has(draft.account.id)} count={count} balance={draft.account ? (balances.get(draft.account.id) ?? 0) : null} />}
    </Sheet>
  )
}

function AccountForm({ account, space, onDone, currencies, mainCurrency, used, count, balance }: { account?: Account; space: string; onDone: () => void; currencies: string[]; mainCurrency: string; used: boolean; count: number; balance: number | null }) {
  const [name, setName] = useState(account?.name ?? '')
  const [currency, setCurrency] = useState(account?.currency ?? mainCurrency)
  const [kind, setKind] = useState<AccountKind>(account?.kind ?? 'card')
  const [initial, setInitial] = useState(account && account.initial ? formatPlain(account.initial, account.currency).replace(/\s/g, '') : '')
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const today = todayIso()
  const [rate, setRate] = useState(account?.rate ? String(account.rate).replace('.', ',') : '')
  const [opened, setOpened] = useState(account?.opened ?? today)
  const [until, setUntil] = useState(account?.until ?? '')
  const [cap, setCap] = useState<Capitalization>(account?.capitalization === 'none' ? 'none' : 'monthly')
  const rateNum = Number(rate.replace(/\s/g, '').replace(',', '.'))
  const initialMinor = (() => {
    const v = initial.trim() ? parseTyped(initial, currencyDigits(currency)) : 0
    return v ?? 0
  })()
  const terms = kind === 'deposit' ? depositTerms({ kind, rate: rateNum > 0 ? rateNum : null, opened, until: until || null, capitalization: cap }) : null
  // Новый счёт: остаток — начальный; у существующего — текущий с поправкой на изменённый начальный.
  const est = terms ? estimateDeposit((balance ?? 0) - (account?.initial ?? 0) + initialMinor, terms, today) : null
  const dayLong = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Назовите счёт.')
    const v = initial.trim() ? parseTyped(initial, currencyDigits(currency)) : 0
    if (v === null) return setError('Остаток — число, например 1500, 1 500,50 или -200.')
    if (kind === 'deposit' && rate.trim() && !(rateNum > 0 && rateNum < 100)) return setError('Ставка — число процентов годовых, например 16 или 16,5.')
    if (kind === 'deposit' && until && until <= opened) return setError('Дата окончания — позже даты открытия.')
    const dep = kind === 'deposit' && rateNum > 0 ? { rate: rateNum, opened, until: until || null, capitalization: cap } : { rate: null, opened: null, until: null, capitalization: null }
    await save('account', account?.id ?? newId(), { name: name.trim(), currency, kind, initial: v, order: account?.order ?? count, ...dep }, account ? {} : { space })
    onDone()
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Название" value={name} onChange={(e) => setName(e.target.value)} placeholder="Карта, Наличные, Вклад…" autoFocus={!account} enterKeyHint="next" />
      <div className="field">
        <span className="field-label">Вид</span>
        <div className="chips-wrap" role="radiogroup" aria-label="Вид счёта">
          {KINDS.map(([k, label]) => (
            <button type="button" key={k} role="radio" aria-checked={kind === k} className="chip" onClick={() => setKind(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Валюта</span>
        <div className="chips-wrap" role="radiogroup" aria-label="Валюта">
          {[...new Set([...currencies, currency])].map((c) => (
            <button type="button" key={c} role="radio" aria-checked={currency === c} className="chip" disabled={used && c !== currency} onClick={() => setCurrency(c)}>
              {currencySymbol(c)} {c}
            </button>
          ))}
          {!used && (
            <button type="button" className="chip" onClick={() => setPicking(true)}>
              Другая…
            </button>
          )}
        </div>
        {used && <small className="hint">По счёту уже есть операции — валюту не поменять.</small>}
      </div>
      <Field label={`Начальный остаток, ${currencySymbol(currency)}`} inputMode="decimal" value={initial} onChange={(e) => setInitial(e.target.value)} placeholder="0" hint="Сколько было на счёте до первой записанной операции." />
      {kind === 'deposit' && (
        <div className="deposit-terms stack">
          <div className="deposit-row">
            <Field label="Ставка, % годовых" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="16" />
            <div className="field">
              <span className="field-label">Капитализация</span>
              <div className="seg seg-sm" role="radiogroup" aria-label="Капитализация">
                <button type="button" role="radio" aria-checked={cap === 'monthly'} onClick={() => setCap('monthly')}>
                  Ежемес.
                </button>
                <button type="button" role="radio" aria-checked={cap === 'none'} onClick={() => setCap('none')}>
                  Нет
                </button>
              </div>
            </div>
          </div>
          <div className="deposit-row">
            <Field label="Открыт" type="date" value={opened} onChange={(e) => setOpened(e.target.value || today)} />
            <Field label="До (если срочный)" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </div>
          {est && (
            <div className="deposit-est" aria-label="Расчёт процентов">
              <div>
                <span className="k">{est.closed ? 'Начислено за срок' : 'Набежало с открытия'}</span>
                <span className="num strong amount-income">≈ +{formatMoney(est.closed && est.atEnd ? est.atEnd.interest : est.earned, currency)}</span>
              </div>
              {est.atEnd && !est.closed && (
                <div>
                  <span className="k">К {dayLong(est.atEnd.date)}</span>
                  <span className="num strong">
                    ≈ {formatMoney(est.atEnd.total, currency)} <span className="amount-income">(+{formatMoney(est.atEnd.interest, currency)})</span>
                  </span>
                </div>
              )}
              {!est.closed && (
                <div>
                  <span className="k">Сейчас в месяц</span>
                  <span className="num">≈ {formatMoney(est.perMonth, currency)}</span>
                </div>
              )}
              <p className="sub faint">Примерно: от текущего остатка, как будто он лежит со дня открытия. Банк считает по остатку каждого дня.</p>
            </div>
          )}
        </div>
      )}
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-block">Сохранить</button>
      {account && (
        <button
          type="button"
          className="btn btn-ghost btn-block danger-text"
          onClick={() => {
            if (used) {
              void save('account', account.id, { archived: !account.archived })
              toast(account.archived ? 'Счёт возвращён из архива' : 'Счёт в архиве: история сохранена, в новых операциях его нет')
            } else {
              void removeObj(account.id)
              toast('Счёт удалён')
            }
            onDone()
          }}
        >
          {used ? <Archive size={18} aria-hidden /> : <Trash2 size={18} aria-hidden />}
          {used ? (account.archived ? 'Вернуть из архива' : 'В архив') : 'Удалить счёт'}
        </button>
      )}
      <CurrencyPicker open={picking} onClose={() => setPicking(false)} value={currency} onPick={setCurrency} top={currencies} />
    </form>
  )
}
