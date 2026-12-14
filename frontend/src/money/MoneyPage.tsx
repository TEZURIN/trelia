// «Деньги» (макет 5): баланс, счета, полоса расходов по категориям за период, «Расход» / «Доход»,
// по категориям (ранжированные полосы) и список операций.
import { fitLen } from '../components/fields'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, Banknote, CalendarClock, ChevronLeft, ChevronRight, CreditCard, Landmark, Minus, Plus, ScanLine, Tags, Users, Wallet } from 'lucide-react'

import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { useSession } from '../session'
import { shortName, useSpaces } from '../spaces/actions'
import { removeObj, useObjects } from '../store'
import { toast } from '../toast'
import { dueLabel, monthIn } from '../tasks/format'
import { type Task, paymentsInRange } from '../tasks/lists'
import { AccountSheet, type AccountDraft } from './AccountSheet'
import { BudgetCard, BudgetsSheet } from './Budgets'
import { budgetRows } from './budgets'
import { CategoriesSheet } from './CategoriesSheet'
import { CategoryIcon } from './CategoryIcon'
import { ForecastCard, ForecastSheet } from './Forecast'
import { forecast } from './forecast'
import { slotVar } from './palette'
import { formatMoney } from './currency'
import { SegBar } from './SegBar'
import { depositTerms, estimateDeposit } from './deposit'
import { toMain } from './fx'
import { useFx } from './fxStore'
import { useMoneySettings } from './model'
import { type Account, type Category, type PeriodKind, type Txn, accountBalances, categoryAverages, categoryTotals, inPeriod, periodRange, shiftPeriod, todayIso } from './stats'

const fxDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
import { TransferSheet } from './TransferSheet'
import { TxnSheet, type TxnDraft } from './TxnSheet'
import { PaymentsSheet } from './PaymentsSheet'
import { OpsList } from './OpsList'
import { SpendCalendar } from './SpendCalendar'
import { calendarMonth } from './calendar'

const SCOPE_KEY = 'trelia.moneyScope'

const ACC_ICON = { card: CreditCard, cash: Banknote, deposit: Landmark, other: Wallet } as const

const PERIODS: [PeriodKind, string][] = [
  ['day', 'День'],
  ['week', 'Неделя'],
  ['month', 'Месяц'],
  ['year', 'Год'],
]

export function MoneyPage() {
  const settings = useMoneySettings()
  const main = settings.main_currency
  const fx = useFx()
  // Чьи деньги на экране: '' — свои, id группы — бюджет группы (SPEC.md 5.9). Выбор помнится на устройстве.
  const spaces = useSpaces() ?? []
  const [scopeRaw, setScopeRaw] = useState(() => localStorage.getItem(SCOPE_KEY) ?? '')
  const scope = spaces.some((s) => s.id === scopeRaw) ? scopeRaw : ''
  const setScope = (v: string) => {
    localStorage.setItem(SCOPE_KEY, v)
    setScopeRaw(v)
    setActiveCat(null)
  }
  const accountsRaw = useObjects<Account>('account')
  const allAccounts = useMemo(() => [...(accountsRaw ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [accountsRaw])
  const accounts = allAccounts.filter((a) => a._space === scope)
  const categories = (useObjects<Category>('category') ?? []).filter((c) => c._space === scope)
  const allTxns = useObjects<Txn>('txn') ?? []
  // Операции этого места + переводы, которые касаются его счетов (с личного на общий видно с обеих сторон).
  const shownAcc = new Set(accounts.map((a) => a.id))
  const txns = allTxns.filter((t) => t._space === scope || (t.kind === 'transfer' && (shownAcc.has(t.account_id) || shownAcc.has(t.to_account_id ?? ''))))
  const space = spaces.find((s) => s.id === scope)
  const me = useSession()
  const myId = me.status === 'in' ? me.session.userId : ''
  const who = new Map((space?.members ?? []).filter((m) => m.user_id !== myId).map((m) => [m.user_id, shortName(m.email)]))
  const [kind, setKind] = useState<PeriodKind>('month')
  const [anchor, setAnchor] = useState(todayIso())
  const [view, setView] = useState<'cats' | 'ops' | 'cal'>('cats')
  const [txnDraft, setTxnDraft] = useState<TxnDraft | null>(null)
  const [paymentsOpen, setPaymentsOpen] = useState(false)
  const scanRef = useRef<HTMLInputElement>(null)
  // Фото чека из «Поделиться» (share/ShareSheet): открыть расход с ним один раз и забыть.
  const location = useLocation()
  const navigate = useNavigate()
  const sharedScan = (location.state as { scan?: File } | null)?.scan
  const [scanSeen, setScanSeen] = useState<File | null>(null)
  if (sharedScan && sharedScan !== scanSeen) {
    setScanSeen(sharedScan)
    setTxnDraft({ kind: 'expense', scan: sharedScan })
  }
  useEffect(() => {
    if (sharedScan) navigate('.', { replace: true, state: null })
  }, [sharedScan, navigate])
  const [accDraft, setAccDraft] = useState<AccountDraft | null>(null)
  const [transfer, setTransfer] = useState(false)
  const [periodOpen, setPeriodOpen] = useState(false)
  const [transferInfo, setTransferInfo] = useState<Txn | null>(null)
  const [catsOpen, setCatsOpen] = useState(false)
  const [forecastOpen, setForecastOpen] = useState(false)
  const [budgetsOpen, setBudgetsOpen] = useState(false)
  // Выбранная категория: подсвечена в полосе и в списке «По категориям».
  const [activeCat, setActiveCat] = useState<string | null>(null)
  const tasks = (useObjects<Task>('task') ?? []).filter((t) => t._space === scope)
  const today = todayIso()
  const month = periodRange('month', today)

  const period = periodRange(kind, anchor)
  const isCurrent = period.from <= todayIso() && todayIso() <= period.to
  const balances = accountBalances(accounts, allTxns)
  const live = accounts.filter((a) => !a.archived)
  // Остатки — по текущему курсу; операции — по курсу на момент записи (SPEC.md 5.6).
  let totalMain = 0
  let depositMain = 0
  const noRate = new Map<string, number>()
  for (const a of live) {
    const bal = balances.get(a.id) ?? 0
    const v = toMain({ amount: bal, currency: a.currency }, main, fx)
    if (v === null) noRate.set(a.currency, (noRate.get(a.currency) ?? 0) + bal)
    else {
      totalMain += v
      if (a.kind === 'deposit') depositMain += v
    }
  }
  // Вклады: сколько набежало процентов (оценка, money/deposit.ts) — в карточке счёта.
  const depositEst = new Map(
    live.flatMap((a) => {
      const t = depositTerms(a)
      return t ? [[a.id, estimateDeposit(balances.get(a.id) ?? 0, t, today)] as const] : []
    }),
  )
  const foreignAccounts = live.some((a) => a.currency !== main)

  const catById = new Map(categories.map((c) => [c.id, c]))
  const value = (t: Txn) => toMain(t, main, fx)
  const exp = categoryTotals(txns, period, 'expense', value)
  const inc = categoryTotals(txns, period, 'income', value)
  const expenses = exp.totals
  const incomeSum = inc.totals.reduce((n, x) => n + x.sum, 0)
  const expenseSum = expenses.reduce((n, x) => n + x.sum, 0)
  // Средние траты по категориям в месяц — за полные прошлые месяцы (до 6), под каждой строкой списка.
  const avgs = categoryAverages(txns, today, 'expense', value)
  const slices = expenses.map((e) => {
    const c = catById.get(e.category_id)
    return { id: e.category_id, name: c?.name ?? 'Без категории', color: c?.color ?? 'gray', sum: e.sum }
  })
  // К оплате в текущем месяце — независимо от выбранного периода (SPEC.md 2.4.2).
  const dueList = paymentsInRange(tasks, month.from, month.to, main, today, fx)
  const dueSum = dueList.reduce((n, p) => n + p.amount, 0)
  // Прогноз на следующий месяц — на экране текущего периода.
  const fc = isCurrent ? forecast({ tasks, txns, today, main, fx }) : null
  // Бюджеты — всегда на текущий месяц, на экране текущего периода.
  const budgets = isCurrent ? budgetRows(categories, txns, month, main, fx) : []
  const monthSpent = new Map(categoryTotals(txns, month, 'expense', value).totals.map((x) => [x.category_id, x.sum]))
  const typical = new Map((fc?.typical?.cats ?? []).map((c) => [c.category_id, c.sum]))
  const missing = [...new Set([...exp.missing, ...inc.missing])]
  const converted = txns.some((t) => t.kind !== 'transfer' && t.currency !== main && inPeriod(t, period))
  const periodTxns = txns.filter((t) => inPeriod(t, period)).sort((a, b) => (a.date === b.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date)))
  const lastAccountId = [...txns].sort((a, b) => b.id.localeCompare(a.id)).find((t) => t.kind !== 'transfer')?.account_id
  // Календарь трат — месяц опорной даты; платежи — на весь этот месяц.
  const calMonth = periodRange('month', anchor)
  const cal = view === 'cal' ? calendarMonth({ anchor, today, txns, value, payments: paymentsInRange(tasks, calMonth.from, calMonth.to, main, today, fx) }) : null
  const usedIds = new Set(allTxns.flatMap((t) => [t.account_id, t.to_account_id ?? '']))

  return (
    <div className="page money">
      <PageHeader
        title="Деньги"
        help="money"
        sub={
          <div className="period-ctl">
            <button className="icon-btn icon-btn-sm" aria-label="Предыдущий период" onClick={() => setAnchor((a) => shiftPeriod(kind, a, -1))}>
              <ChevronLeft size={18} />
            </button>
            <button className="chip period-chip" onClick={() => setPeriodOpen(true)} aria-label={`Период: ${period.label}. Изменить`}>
              {period.label}
            </button>
            <button className="icon-btn icon-btn-sm" aria-label="Следующий период" disabled={isCurrent} onClick={() => setAnchor((a) => shiftPeriod(kind, a, 1))}>
              <ChevronRight size={18} />
            </button>
          </div>
        }
      />

      {spaces.length > 0 && (
        <div className="seg scope-seg" role="tablist" aria-label="Чей бюджет">
          <button role="tab" aria-selected={scope === ''} onClick={() => setScope('')}>
            <span>Моё</span>
          </button>
          {spaces.map((s) => (
            <button key={s.id} role="tab" aria-selected={scope === s.id} onClick={() => setScope(s.id)}>
              <Users size={15} aria-hidden />
              <span>{s.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="balance">
        <div className="k">Всего на счетах</div>
        <div className="v num">{formatMoney(totalMain, main)}</div>
        {foreignAccounts && !noRate.size && fx && <div className="x">с пересчётом по курсу на {fxDay(fx.date)}</div>}
        {depositMain > 0 && (
          <div className="balance-split num">
            <span>
              Свободно <b>{formatMoney(totalMain - depositMain, main)}</b>
            </span>
            <span>
              На вкладах <b>{formatMoney(depositMain, main)}</b>
            </span>
          </div>
        )}
        {[...noRate].map(([cur, sum]) => (
          <div key={cur} className="x num">
            + {formatMoney(sum, cur)} <span className="faint">(курса нет)</span>
          </div>
        ))}
      </div>

      <div className="accounts" role="list" aria-label="Счета">
        {live.map((a) => {
          const Icon = ACC_ICON[a.kind ?? 'other']
          const est = depositEst.get(a.id)
          return (
            <button key={a.id} role="listitem" className={`acc${a.kind === 'deposit' ? ' acc-deposit' : ''}`} onClick={() => setAccDraft({ account: a })}>
              <span className="acc-top">
                <Icon size={15} aria-hidden />
                <span className="k ellipsis">{a.name}</span>
              </span>
              <span className="v num" style={fitLen(formatMoney(balances.get(a.id) ?? 0, a.currency))}>{formatMoney(balances.get(a.id) ?? 0, a.currency)}</span>
              {est ? (
                <span className="acc-sub num amount-income ellipsis">
                  {est.closed ? 'срок вышел' : `≈ +${formatMoney(est.earned, a.currency)} · ${String(a.rate).replace('.', ',')}%`}
                </span>
              ) : a.kind === 'deposit' ? (
                <span className="acc-sub faint ellipsis">укажите ставку</span>
              ) : null}
            </button>
          )
        })}
      </div>
      <div className="acc-actions">
        {(live.length > 1 || (scope && live.length > 0)) && (
          <button className="btn btn-soft" onClick={() => setTransfer(true)}>
            <ArrowLeftRight size={17} aria-hidden /> Перевод
          </button>
        )}
        <button className="btn btn-soft" onClick={() => setAccDraft({ space: scope })}>
          <Plus size={17} aria-hidden /> Счёт
        </button>
      </div>

      {dueList.length > 0 && (
        <button className="card due-card" onClick={() => setPaymentsOpen(true)} aria-label={`К оплате в ${monthIn(today)}: ${formatMoney(dueSum, main)}. Все платежи`}>
          <div className="due-head">
            <span className="k">
              <CalendarClock size={16} aria-hidden /> К оплате в {monthIn(today)}
            </span>
            <span className="num strong">{formatMoney(dueSum, main)}</span>
          </div>
          {dueList.slice(0, 3).map((p) => (
            <div key={`${p.task.id}:${p.date}`} className="due-line">
              <span className={`due-date num${p.date < today ? ' late' : ''}`}>{dueLabel(p.date, today)}</span>
              <span className="grow ellipsis">{p.task.title}</span>
              <span className="num">{formatMoney(p.task.amount!, p.task.currency ?? main)}</span>
            </div>
          ))}
          {dueList.length > 3 && <div className="due-more sub">и ещё {dueList.length - 3}</div>}
        </button>
      )}

      {isCurrent && <BudgetCard rows={budgets} cur={main} today={today} month={month} onOpen={() => setBudgetsOpen(true)} />}
      {fc && <ForecastCard f={fc} cur={main} onOpen={() => setForecastOpen(true)} />}

      {expenseSum > 0 ? (
        <SegBar
          slices={slices}
          currency={main}
          active={activeCat}
          onActive={setActiveCat}
          sub={incomeSum > 0 && <span className="income-k num"> · доходы {formatMoney(incomeSum, main)}</span>}
        />
      ) : (
        <div className="donut-empty">
          <div className="k">Расходов за {kind === 'day' ? 'день' : kind === 'week' ? 'неделю' : kind === 'month' ? 'месяц' : 'год'} нет</div>
          {incomeSum > 0 && <div className="k income-k num">Доходы {formatMoney(incomeSum, main)}</div>}
        </div>
      )}
      {missing.length > 0 && <p className="small muted center">Операции в {missing.join(', ')} не вошли: курса пока нет — он появится при связи с сервером.</p>}
      {!missing.length && converted && <p className="small muted center">Операции в других валютах — по курсу на день записи.</p>}

      <div className="big-btns with-scan">
        <button className="b-exp" onClick={() => setTxnDraft({ kind: 'expense' })}>
          <Minus size={20} strokeWidth={2.6} aria-hidden /> Расход
        </button>
        <button className="b-inc" onClick={() => setTxnDraft({ kind: 'income' })}>
          <Plus size={20} strokeWidth={2.6} aria-hidden /> Доход
        </button>
        <button className="b-scan" aria-label="Сканировать чек" title="Сканировать чек" onClick={() => scanRef.current?.click()}>
          <ScanLine size={22} aria-hidden />
        </button>
        <input
          ref={scanRef}
          type="file"
          accept="image/*"
          hidden
          aria-hidden
          tabIndex={-1}
          data-testid="scan-file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) setTxnDraft({ kind: 'expense', scan: f })
          }}
        />
      </div>

      <div className="seg view-seg" role="tablist" aria-label="Вид списка">
        <button role="tab" aria-selected={view === 'cats'} onClick={() => setView('cats')}>
          Категории
        </button>
        <button role="tab" aria-selected={view === 'ops'} onClick={() => setView('ops')}>
          Операции
        </button>
        <button
          role="tab"
          aria-selected={view === 'cal'}
          onClick={() => {
            setView('cal')
            setKind('month')
          }}
        >
          Календарь
        </button>
      </div>

      {cal ? (
        <SpendCalendar
          cal={cal}
          today={today}
          main={main}
          txns={txns}
          cats={catById}
          accounts={accounts}
          canNext={calMonth.to < today}
          onShift={(n) => {
            setKind('month')
            setAnchor((a) => shiftPeriod('month', a, n))
          }}
          onOpenTxn={(t) => setTxnDraft({ kind: t.kind === 'income' ? 'income' : 'expense', txn: t })}
          onAdd={(date) => setTxnDraft({ kind: 'expense', date })}
        />
      ) : view === 'cats' ? (
        slices.length ? (
          <div className="card cat-list">
            {slices.map((s) => {
              const c = catById.get(s.id)
              return (
                <button key={s.id} className="row" data-on={activeCat === s.id ? '' : undefined} aria-pressed={activeCat === s.id} onClick={() => setActiveCat((a) => (a === s.id ? null : s.id))}>
                  <span className="cat-ico sm" style={{ background: slotVar(s.color) }}>
                    <CategoryIcon icon={c?.icon ?? 'ellipsis'} size={18} />
                  </span>
                  <div className="grow">
                    <div className="row-top">
                      <span>{s.name}</span>
                      <span className="num strong">{formatMoney(s.sum, main)}</span>
                    </div>
                    <div className="bar" aria-hidden>
                      <i style={{ width: `${(s.sum / slices[0].sum) * 100}%` }} />
                    </div>
                    {avgs.avg.get(s.id) ? <AvgLine avg={avgs.avg.get(s.id)!} months={avgs.months} sum={kind === 'month' ? s.sum : null} cur={main} /> : null}
                  </div>
                </button>
              )
            })}
          </div>
        ) : (
          <EmptyOps />
        )
      ) : periodTxns.length ? (
        <OpsList txns={periodTxns} cats={catById} accounts={allAccounts} who={who} onOpen={(t) => (t.kind === 'transfer' ? setTransferInfo(t) : setTxnDraft({ kind: t.kind, txn: t }))} />
      ) : (
        <EmptyOps />
      )}

      {view === 'cats' && (
        <button className="link-btn center-link" onClick={() => setCatsOpen(true)}>
          <Tags size={16} aria-hidden /> Настроить категории
        </button>
      )}

      <PaymentsSheet open={paymentsOpen} onClose={() => setPaymentsOpen(false)} title={`К оплате в ${monthIn(today)}`} list={dueList} total={dueSum} main={main} today={today} />
      <TxnSheet draft={txnDraft} onClose={() => setTxnDraft(null)} accounts={accounts} lastAccountId={lastAccountId} />
      <CategoriesSheet open={catsOpen} onClose={() => setCatsOpen(false)} space={scope} />
      <BudgetsSheet open={budgetsOpen} onClose={() => setBudgetsOpen(false)} categories={categories} cur={main} spent={monthSpent} typical={typical} />
      {fc && <ForecastSheet f={fc} cur={main} categories={catById} open={forecastOpen} onClose={() => setForecastOpen(false)} />}
      <AccountSheet draft={accDraft} onClose={() => setAccDraft(null)} currencies={settings.currencies} mainCurrency={main} usedIds={usedIds} count={accounts.length} balances={balances} />
      {/* В бюджете группы — переводы и со своих счетов на общие. */}
      <TransferSheet open={transfer} onClose={() => setTransfer(false)} accounts={scope ? [...accounts, ...allAccounts.filter((a) => a._space === '')] : accounts} />

      <Sheet open={periodOpen} onClose={() => setPeriodOpen(false)} title="Период">
        <div className="seg" role="radiogroup" aria-label="Длина периода">
          {PERIODS.map(([k, label]) => (
            <button
              key={k}
              role="radio"
              aria-checked={kind === k}
              onClick={() => {
                setKind(k)
                setPeriodOpen(false)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className="btn btn-soft btn-block"
          style={{ marginTop: 14 }}
          onClick={() => {
            setAnchor(todayIso())
            setPeriodOpen(false)
          }}
        >
          К текущему
        </button>
      </Sheet>

      <Sheet open={!!transferInfo} onClose={() => setTransferInfo(null)} title="Перевод">
        {transferInfo && (
          <div className="stack">
            <p>
              {allAccounts.find((a) => a.id === transferInfo.account_id)?.name ?? 'личный счёт'} → {allAccounts.find((a) => a.id === transferInfo.to_account_id)?.name ?? 'личный счёт'}
            </p>
            <p className="num strong">
              {formatMoney(transferInfo.amount, transferInfo.currency)}
              {transferInfo.to_amount !== undefined && transferInfo.to_amount !== transferInfo.amount && ` → ${formatMoney(transferInfo.to_amount, allAccounts.find((a) => a.id === transferInfo.to_account_id)?.currency ?? transferInfo.currency)}`}
            </p>
            <button
              className="btn btn-danger btn-block"
              onClick={() => {
                void removeObj(transferInfo.id)
                setTransferInfo(null)
                toast('Перевод удалён')
              }}
            >
              Удалить перевод
            </button>
          </div>
        )}
      </Sheet>
    </div>
  )
}

function EmptyOps() {
  return (
    <div className="empty card">
      <div className="empty-icon">
        <Wallet size={22} />
      </div>
      <h2>Операций нет</h2>
      <p>Нажмите «Расход» или «Доход»: категория, сумма — готово. Или сфотографируйте чек — сумму и дату возьмём из QR-кода.</p>
    </div>
  )
}

/** «в среднем 12 300 ₽ в месяц (за 3 мес.)»; в месяце — и сравнение: заметно больше или меньше обычного. */
function AvgLine({ avg, months, sum, cur }: { avg: number; months: number; sum: number | null; cur: string }) {
  const diff = sum === null ? 0 : (sum - avg) / avg
  const note = sum === null || Math.abs(diff) < 0.15 ? null : diff > 0 ? `на ${Math.round(diff * 100)}% больше` : `на ${Math.round(-diff * 100)}% меньше`
  return (
    <div className="cat-avg">
      <span className="num">
        в среднем {formatMoney(avg, cur)} в месяц{months < 6 ? ` (за ${months} мес.)` : ''}
      </span>
      {note && <span className={`cat-avg-note ${diff > 0 ? 'up' : 'down'}`}>{note}</span>}
    </div>
  )
}
