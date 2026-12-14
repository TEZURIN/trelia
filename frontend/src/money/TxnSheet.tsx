// Новый расход / доход в два касания (макет 6): категория → сумма на своей клавиатуре → ✓.
// Счёт, дата и комментарий — по желанию; счёт и дата — нативные списки и календарь телефона.
// «Чек»: фото кассового чека — сумма, дата и вид из QR-кода (receipt.ts), фото прикладывается к операции.
import { useEffect, useRef, useState } from 'react'
import { ArrowRightLeft, Calendar, Check, CreditCard, Delete, LoaderCircle, MessageSquare, Plus, ReceiptText, Trash2, X } from 'lucide-react'

import { api } from '../api'
import { Lightbox, Thumb } from '../attachments/AttachmentsBlock'
import { prepareFile } from '../attachments/image'
import { type Attachment, MAX_FILE, type Prepared, addAttachment, formatSize, removeAttachment, restoreAttachment } from '../attachments/model'
import { Sheet } from '../components/Sheet'
import { db } from '../db'
import { newId, removeObj, save, useObjects } from '../store'
import { toast } from '../toast'
import { BACKSPACE, evalAmount, keypad, prettyExpr } from './calc'
import { CategoriesSheet } from './CategoriesSheet'
import { visibleCategories } from './categories'
import { CategoryIcon } from './CategoryIcon'
import { slotVar } from './palette'
import { currencyDigits, currencySymbol, formatMoney, formatPlain } from './currency'
import { type FxRates, convertMinor, rateOf } from './fx'
import { useFx } from './fxStore'
import { useMoneySettings } from './model'
import type { Account, Category, CategoryKind, Txn } from './stats'
import { todayIso } from './stats'
import { budgetNotice } from './budgets'
import { findReceiptQr, parseReceiptQr } from './receipt'

/** scan — фото чека, выбранное до открытия окна (кнопка «Сканировать чек» в «Деньгах»); date — день новой операции (из календаря трат). */
export type TxnDraft = { kind: CategoryKind; txn?: Txn; scan?: File; date?: string }

type PendingReceipt = { prep: Prepared; key: string }

const extOf = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot).toLowerCase() : '.jpg'
}
const dayLabel = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

const KEYS = ['7', '8', '9', BACKSPACE, '4', '5', '6', '+', '1', '2', '3', 'ok', '−', '0', ',']

export function TxnSheet({ draft, onClose, accounts, lastAccountId }: { draft: TxnDraft | null; onClose: () => void; accounts: Account[]; lastAccountId?: string }) {
  return (
    <Sheet open={!!draft} onClose={onClose} title={draft?.txn ? 'Операция' : draft?.kind === 'income' ? 'Новый доход' : 'Новый расход'}>
      {draft && <TxnForm key={draft.txn?.id ?? `${draft.kind}:${draft.date ?? ''}`} draft={draft} onDone={onClose} accounts={accounts} lastAccountId={lastAccountId} />}
    </Sheet>
  )
}

function TxnForm({ draft, onDone, accounts, lastAccountId }: { draft: TxnDraft; onDone: () => void; accounts: Account[]; lastAccountId?: string }) {
  const editing = draft.txn
  const [kind, setKind] = useState<CategoryKind>(editing && editing.kind !== 'transfer' ? editing.kind : draft.kind)
  const allCats = useObjects<Category>('category') ?? []
  const [newCat, setNewCat] = useState(false)
  const live = accounts.filter((a) => !a.archived)
  const [pickedAccountId, setAccountId] = useState(editing?.account_id ?? (live.find((a) => a.id === lastAccountId) ?? live[0])?.id)
  // Окно открыто раньше, чем появился первый счёт (новый аккаунт), — берём его, когда появится.
  const accountId = pickedAccountId ?? (live.find((a) => a.id === lastAccountId) ?? live[0])?.id
  const account = accounts.find((a) => a.id === accountId)
  const currency = account?.currency ?? 'RUB'
  const digits = currencyDigits(currency)
  const [categoryId, setCategoryId] = useState(editing?.category_id)
  // Категории — того же места, что и счёт: у группы свои (SPEC.md 5.9).
  const scope = (account as (Account & { _space?: string }) | undefined)?._space ?? ''
  const categories = visibleCategories(
    allCats.filter((c) => c._space === scope),
    kind,
    categoryId,
  )
  const [expr, setExpr] = useState(editing ? formatPlain(editing.amount, currency).replace(/\s/g, '') : '')
  const [date, setDate] = useState(editing?.date ?? draft.date ?? todayIso())
  const [comment, setComment] = useState(editing?.comment ?? '')
  const [showComment, setShowComment] = useState(!!editing?.comment)
  const amount = evalAmount(expr, digits)
  const canSave = !!amount && !!categoryId && !!account

  // Фото чека: новое ждёт сохранения операции, уже приложенные — под формой.
  const [receipt, setReceipt] = useState<PendingReceipt | null>(null)
  const [scanning, setScanning] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const allAtts = useObjects<Attachment>('attachment')
  const atts = editing ? (allAtts ?? []).filter((a) => a.txn_id === editing.id) : []
  const [lightbox, setLightbox] = useState<Attachment | null>(null)

  const scan = async (file: File) => {
    setScanning(true)
    try {
      const [prep, qr] = await Promise.all([prepareFile(file), findReceiptQr(file).catch(() => null)])
      if (prep.data.length > MAX_FILE) {
        toast(`Фото больше ${formatSize(MAX_FILE)} — не приложить`, { tone: 'error' })
        return
      }
      const r = qr ? parseReceiptQr(qr) : null
      setReceipt({ prep: { ...prep, name: `Чек ${r?.date ?? date}${extOf(prep.name)}` }, key: r?.key ?? '' })
      if (!r) {
        toast('QR-код чека не найден — фото приложено, сумму введите сами')
        return
      }
      const dup = r.key
        ? (await db.objects.where('type').equals('txn').toArray()).find((o) => !o.data.deleted && o.data.receipt === r.key && o.id !== editing?.id)
        : undefined
      const what = `${formatMoney(r.amount, 'RUB')}, ${dayLabel(r.date)}${r.time ? ` в ${r.time}` : ''}`
      const apply = () => {
        // Сумма на чеке — в рублях: переключаемся на рублёвый счёт, если выбран другой.
        const rub = account?.currency === 'RUB' ? account : live.find((a) => a.currency === 'RUB')
        if (rub && rub.id !== accountId) setAccountId(rub.id)
        if (r.kind !== kind) {
          setKind(r.kind)
          setCategoryId(undefined)
        }
        setExpr(formatPlain(r.amount, 'RUB').replace(/\s/g, ''))
        setDate(r.date)
        if (!rub) toast(`На чеке ${what} — а рублёвого счёта нет, проверьте сумму`, { tone: 'error' })
      }
      if (dup) {
        toast(`Этот чек уже записан: ${formatMoney(Number(dup.data.amount), String(dup.data.currency))}, ${dayLabel(String(dup.data.date))}`, { tone: 'error' })
        if (!editing) apply()
      } else if (editing) {
        // У записанной операции поля молча не меняем — только по просьбе.
        toast(`На чеке ${what}`, { action: { label: 'Подставить', onClick: apply } })
      } else {
        apply()
        toast(`С чека: ${what}`)
      }
    } finally {
      setScanning(false)
    }
  }

  // Фото выбрано до открытия окна — разобрать один раз.
  const scanned = useRef(false)
  useEffect(() => {
    if (draft.scan && !scanned.current) {
      scanned.current = true
      void scan(draft.scan)
    }
  })

  // Курс (SPEC.md 5.6): для операции не в основной валюте — курс на дату операции, его можно поправить.
  const main = useMoneySettings().main_currency
  const fx = useFx()
  const foreign = currency !== main
  const savedRate = editing?.rate && editing.rate_to === main && editing.currency === currency ? editing.rate : null
  const [rateText, setRateText] = useState<string | null>(savedRate ? String(savedRate).replace('.', ',') : null)
  const [rateOpen, setRateOpen] = useState(false)
  const [dayFxFor, setDayFxFor] = useState<{ date: string; fx: FxRates } | null>(null)
  useEffect(() => {
    // Задним числом — курс того дня (если сервер его знает); сегодня — текущий снимок.
    if (!foreign || date === todayIso()) return
    let alive = true
    api<FxRates>('GET', `/fx/rates?date=${date}`)
      .then((r) => alive && setDayFxFor({ date, fx: r }))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [foreign, date])
  const dayFx = dayFxFor?.date === date && date !== todayIso() ? dayFxFor.fx : null
  const autoRate = foreign ? rateOf(currency, main, dayFx ?? fx) : null
  const manual = rateText !== null ? Number(rateText.replace(/\s/g, '').replace(',', '.')) : NaN
  const rate = foreign ? (Number.isFinite(manual) && manual > 0 ? manual : autoRate) : null
  const rateLabel = (r: number) => r.toLocaleString('ru-RU', { maximumSignificantDigits: 6 })

  const press = (k: string) => {
    if (k === 'ok') return void submit()
    setExpr((e) => keypad(e, k, digits))
  }

  const submit = async () => {
    if (!canSave) {
      toast(!categoryId ? 'Выберите категорию' : 'Введите сумму', { tone: 'error' })
      return
    }
    const id = editing?.id ?? newId()
    await save('txn', id, {
      kind,
      amount,
      currency,
      account_id: account.id,
      category_id: categoryId,
      date,
      comment: comment.trim() || '',
      rate: rate ? Number(rate.toPrecision(8)) : null,
      rate_to: rate ? main : null,
      ...(receipt?.key ? { receipt: receipt.key } : {}),
    })
    if (receipt) await addAttachment({ txn_id: id }, receipt.prep)
    onDone()
    const what = `${kind === 'expense' ? 'Расход' : 'Доход'} ${formatMoney(amount, currency)}`
    if (editing) toast(`Сохранено: ${what}`)
    else {
      const note = await budgetNotice(id)
      toast(`Записан ${what.toLowerCase()}${note ? ` · ${note}` : ''}`, { action: { label: 'Отменить', onClick: () => void removeObj(id) } })
    }
  }

  // С клавиатуры компьютера: цифры, +, −, запятая, Backspace, Enter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      const map: Record<string, string> = { Backspace: BACKSPACE, Enter: 'ok', '-': '−', '.': ',' }
      const k = map[e.key] ?? e.key
      if (/^[0-9+,−]$/.test(k) || k === BACKSPACE || k === 'ok') {
        e.preventDefault()
        press(k)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  const dateLabel = date === todayIso() ? 'Сегодня' : new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

  return (
    <div className="txn-form">
      <div className="seg seg-kind" role="radiogroup" aria-label="Тип">
        {(['expense', 'income'] as const).map((k) => (
          <button
            key={k}
            role="radio"
            aria-checked={kind === k}
            data-kind={k}
            onClick={() => {
              setKind(k)
              setCategoryId(undefined)
            }}
          >
            {k === 'expense' ? 'Расход' : 'Доход'}
          </button>
        ))}
      </div>

      <div className="cats" role="radiogroup" aria-label="Категория">
        {categories.map((c) => (
          <button key={c.id} className="cat" role="radio" aria-checked={categoryId === c.id} style={{ color: slotVar(c.color) }} onClick={() => setCategoryId(c.id)}>
            <span className="cat-ico" style={{ background: slotVar(c.color) }}>
              <CategoryIcon icon={c.icon} />
            </span>
            <span className="cat-name">{c.name}</span>
          </button>
        ))}
        <button className="cat cat-add" onClick={() => setNewCat(true)} aria-label="Новая категория">
          <span className="cat-ico">
            <Plus size={20} aria-hidden />
          </span>
          <span className="cat-name">Своя</span>
        </button>
      </div>
      <CategoriesSheet open={newCat} onClose={() => setNewCat(false)} initialKind={kind} startNew onCreated={(id) => setCategoryId(id)} space={scope} />

      <div className="amount" aria-live="polite">
        <div className={`amount-v num${expr ? '' : ' empty'}`}>{expr ? prettyExpr(expr) : '0'}</div>
        {expr && /[+-]/.test(expr.slice(1)) && amount && <div className="amount-eq num">= {formatPlain(amount, currency)}</div>}
        <span className="amount-cur">{currencySymbol(currency)}</span>
        {foreign && amount && rate ? <div className="amount-eq num">≈ {formatMoney(convertMinor(amount, currency, main, rate), main)}</div> : null}
      </div>

      <div className="meta-row">
        <label className="chip chip-select">
          <CreditCard size={15} aria-hidden />
          <span>{account?.name ?? 'Счёт'}</span>
          <select aria-label="Счёт" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {live.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </label>
        <label className="chip chip-select">
          <Calendar size={15} aria-hidden />
          <span>{dateLabel}</span>
          <input type="date" aria-label="Дата" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        {foreign && (
          <button className="chip" onClick={() => setRateOpen((o) => !o)} aria-label="Курс валюты" aria-expanded={rateOpen}>
            <ArrowRightLeft size={15} aria-hidden />
            <span className="num">{rate ? `${rate.toLocaleString('ru-RU', { maximumFractionDigits: rate < 1 ? 4 : 2 })} ${currencySymbol(main)}` : 'Курс?'}</span>
          </button>
        )}
        {!showComment && (
          <button className="chip" onClick={() => setShowComment(true)} aria-label="Комментарий">
            <MessageSquare size={15} aria-hidden />
          </button>
        )}
        <button className="chip" onClick={() => fileRef.current?.click()} disabled={scanning} aria-label="Фото чека">
          {scanning ? <LoaderCircle size={15} className="spin" aria-hidden /> : <ReceiptText size={15} aria-hidden />}
          <span>{scanning ? 'Ищу QR…' : 'Чек'}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          aria-hidden
          tabIndex={-1}
          data-testid="receipt-file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void scan(f)
          }}
        />
      </div>
      {receipt && (
        <div className="receipt-row">
          <ReceiptText size={16} aria-hidden />
          <span className="grow">
            Фото чека приложится · <span className="num">{formatSize(receipt.prep.data.length)}</span>
          </span>
          <button className="icon-btn icon-btn-sm" aria-label="Не прикладывать фото чека" onClick={() => setReceipt(null)}>
            <X size={16} />
          </button>
        </div>
      )}
      {atts.length > 0 && (
        <div className="receipt-row receipt-saved">
          {atts.map((a) => (
            <div key={a.id} className="receipt-thumb">
              <Thumb att={a} onOpen={() => setLightbox(a)} />
            </div>
          ))}
          <span className="grow">{atts.length === 1 ? 'Фото чека' : `Фото чека · ${atts.length}`}</span>
          <button
            className="icon-btn icon-btn-sm"
            aria-label="Удалить фото чека"
            onClick={() => {
              const last = atts[atts.length - 1]
              void removeAttachment(last.id)
              toast('Фото чека удалено', { action: { label: 'Отменить', onClick: () => void restoreAttachment(last.id) } })
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {foreign && rateOpen && (
        <label className="field rate-field">
          <span className="field-label">
            1 {currency} = … {main}
            {rateText === null && autoRate ? ` · по курсу на ${new Date(`${(dayFx ?? fx)!.date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}` : ''}
          </span>
          <input
            inputMode="decimal"
            value={rateText ?? (autoRate ? rateLabel(autoRate) : '')}
            onChange={(e) => setRateText(e.target.value)}
            placeholder="Курс"
            aria-label="Курс"
            enterKeyHint="done"
          />
        </label>
      )}
      {showComment && (
        <label className="field comment-field">
          <span className="visually-hidden">Комментарий</span>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Комментарий" enterKeyHint="done" autoFocus={!editing} />
        </label>
      )}

      <div className="keypad">
        {KEYS.map((k) =>
          k === 'ok' ? (
            <button key={k} className={`key go go-${kind}`} aria-label="Записать" onClick={() => press(k)} disabled={!canSave}>
              <Check size={28} strokeWidth={3} aria-hidden />
            </button>
          ) : (
            <button key={k} className={`key${/[0-9,]/.test(k) ? '' : ' op'}`} aria-label={k === BACKSPACE ? 'Стереть' : undefined} onClick={() => press(k)}>
              {k === BACKSPACE ? <Delete size={22} aria-hidden /> : k}
            </button>
          ),
        )}
      </div>

      <Lightbox att={lightbox} onClose={() => setLightbox(null)} />

      {editing && (
        <button
          className="btn btn-ghost btn-block danger-text"
          onClick={() => {
            const id = editing.id
            void removeObj(id)
            onDone()
            toast('Операция в корзине', { action: { label: 'Отменить', onClick: () => void save('txn', id, { deleted: false }) } })
          }}
        >
          <Trash2 size={18} aria-hidden /> Удалить операцию
        </button>
      )}
    </div>
  )
}
