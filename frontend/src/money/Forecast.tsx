// Прогноз на следующий месяц (SPEC.md 2.3.4, макет docs/mockups/forecast.html, вариант Б).
// Шкала полосы — доход месяца: сплошное — точно (платежи), штриховка — примерно (обычные траты), пустое — что останется.
import { Link } from 'react-router-dom'

import { Sheet } from '../components/Sheet'
import { currencyDigits, formatMoney, formatPlain } from './currency'
import { type Forecast, MONTHS_FOR_IRREGULAR, MONTHS_FOR_TYPICAL } from './forecast'
import type { Category } from './stats'

const MONTH = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const MON_NOM = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const monthName = (iso: string) => MONTH[Number(iso.slice(5, 7)) - 1]
const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]}`
const monthsLine = (months: string[], sums: number[], cur: string) =>
  months.map((m, i) => `${MON_NOM[Number(m.slice(5, 7)) - 1]} ${formatPlain(roundTo(sums[i], cur, 1), cur)}`).join(' · ')

/** Округлить до `step` основных единиц (по умолчанию — до сотен): примерное не притворяется точным. */
function roundTo(minor: number, cur: string, step = 100) {
  const unit = 10 ** currencyDigits(cur) * step
  return Math.round(minor / unit) * unit
}
const approx = (minor: number, cur: string) => `≈ ${formatMoney(roundTo(minor, cur), cur)}`

function totals(f: Forecast) {
  const full = f.history >= MONTHS_FOR_TYPICAL
  const est = full ? (f.typical?.sum ?? 0) : 0
  const income = full ? f.incomeSum + (f.irregular?.sum ?? 0) : 0
  const spend = f.expenseSum + est
  return { full, est, income, spend, left: income - spend }
}

/** Есть ли что показать: платежи на следующий месяц или оценка по истории. */
function hasForecast(f: Forecast) {
  const t = totals(f)
  return f.expenseSum > 0 || (t.full && (t.est > 0 || t.income > 0))
}

export function ForecastCard({ f, cur, onOpen }: { f: Forecast; cur: string; onOpen: () => void }) {
  const { full, est, income, spend, left } = totals(f)
  const name = monthName(f.month.from)
  if (!hasForecast(f))
    return (
      <Link to="/tasks" className="card fc-card fc-empty" aria-label={`Прогноз на ${name.toLowerCase()} пока пуст. Добавить платёж`}>
        <div className="fc-head">
          <span className="k">{name}, прогноз</span>
          <span className="link-btn">Добавить платёж</span>
        </div>
        <p className="sub fc-note">
          Добавьте в задачи регулярные платежи — аренду, кредит, зарплату — и здесь появится прогноз на {name.toLowerCase()}. Обычные траты посчитаем, когда наберётся два полных месяца учёта.
        </p>
      </Link>
    )
  const scale = Math.max(income, spend) || 1
  const pct = (x: number) => `${(x / scale) * 100}%`
  const head = !full ? (
    <span className="num strong">от {formatMoney(f.expenseSum, cur)}</span>
  ) : income <= 0 ? (
    <span className="num strong">{approx(spend, cur)}</span>
  ) : left >= 0 ? (
    <span className="num strong">останется {approx(left, cur)}</span>
  ) : (
    <span className="num fc-over">не хватит {approx(-left, cur)}</span>
  )
  const label = !full
    ? `${name}: обязательные платежи ${formatMoney(f.expenseSum, cur)}`
    : `${name}, прогноз: обязательные ${formatMoney(f.expenseSum, cur)}, обычные траты ${approx(est, cur)}` +
      (income > 0 ? `, доход ${formatMoney(income, cur)}, ${left >= 0 ? `останется ${approx(left, cur)}` : `не хватит ${approx(-left, cur)}`}` : '')

  return (
    <button className="card fc-card" onClick={onOpen} aria-label={`${label}. Из чего сложено`}>
      <div className="fc-head">
        <span className="k">{full ? `${name}, прогноз` : name}</span>
        {head}
      </div>
      <div className="fc-bar" aria-hidden>
        <i className="known" style={{ width: pct(f.expenseSum) }} />
        {est > 0 && <i className="est" style={{ width: pct(est) }} />}
        {income > 0 && left < 0 && <span className="fc-mark" style={{ left: `calc(${pct(income)} - 1px)` }} />}
      </div>
      <div className="fc-leg">
        <div>
          <span className="sw known" />
          Обязательные — точно<span className="num">{formatMoney(f.expenseSum, cur)}</span>
        </div>
        {est > 0 && (
          <div>
            <span className="sw est" />
            Обычные траты — примерно<span className="num">{approx(est, cur)}</span>
          </div>
        )}
        {income > 0 &&
          (left >= 0 ? (
            <div>
              <span className="sw free" />
              Останется из {f.irregular ? approx(income, cur) : formatMoney(income, cur)}
              <span className="num">{approx(left, cur)}</span>
            </div>
          ) : (
            <div>
              <span className="sw income" />
              Доход<span className="num">{f.irregular ? approx(income, cur) : formatMoney(income, cur)}</span>
            </div>
          ))}
      </div>
      {!full && <p className="sub fc-note">Обычные траты посчитаем, когда наберётся два полных месяца учёта.</p>}
    </button>
  )
}

export function ForecastSheet({ f, cur, categories, open, onClose }: { f: Forecast; cur: string; categories: Map<string, Category>; open: boolean; onClose: () => void }) {
  const { full, est, income, spend, left } = totals(f)
  return (
    <Sheet open={open} onClose={onClose} title={`${monthName(f.month.from)}: из чего прогноз`}>
      <div className="stack fc-sheet">
        {full && (
          <section>
            <div className="fc-sec">
              <span>Доходы</span>
              {income > 0 && <span className="num">{f.irregular ? approx(income, cur) : formatMoney(income, cur)}</span>}
            </div>
            <div className="card">
              {f.income.map((p) => (
                <div key={`${p.task.id}:${p.date}`} className="row">
                  <span className="fc-date num">{dayMonth(p.date)}</span>
                  <span className="grow ellipsis">{p.task.title}</span>
                  <span className="num strong">{formatMoney(p.amount, cur)}</span>
                </div>
              ))}
              {f.irregular && (
                <div className="row">
                  <div className="grow">
                    <div>Нерегулярные — примерно</div>
                    <div className="sub">{monthsLine(f.months, f.irregular.months, cur)}</div>
                  </div>
                  <span className="num strong">{approx(f.irregular.sum, cur)}</span>
                </div>
              )}
              {!f.income.length && !f.irregular && <div className="row sub">Повторяющихся доходов нет.</div>}
            </div>
            {!f.income.length && <p className="sub fc-note">Зарплату можно сделать задачей-платежом «Доход» с повтором — она войдёт сюда точно.</p>}
            {!f.irregular && f.history < MONTHS_FOR_IRREGULAR && (
              <p className="sub fc-note">Нерегулярные доходы прибавим «примерно», когда наберётся три полных месяца учёта.</p>
            )}
          </section>
        )}

        <section>
          <div className="fc-sec">
            <span>Обязательные · точно</span>
            <span className="num">{formatMoney(f.expenseSum, cur)}</span>
          </div>
          <div className="card">
            {f.expenses.map((p) => (
              <div key={`${p.task.id}:${p.date}`} className="row">
                <span className="fc-date num">{dayMonth(p.date)}</span>
                <span className="grow ellipsis">
                  {p.task.title}
                  {p.task.currency && p.task.currency !== cur && <span className="sub"> {formatMoney(p.task.amount!, p.task.currency)}</span>}
                </span>
                <span className="num strong">{formatMoney(p.amount, cur)}</span>
              </div>
            ))}
            {!f.expenses.length && <div className="row sub">Платежей в задачах на этот месяц нет.</div>}
          </div>
        </section>

        <section>
          <div className="fc-sec">
            <span>Обычные траты{full ? ' · примерно' : ''}</span>
            {full && <span className="num">{approx(est, cur)}</span>}
          </div>
          <div className="card">
            {full ? (
              (f.typical?.cats ?? []).map((c) => (
                <div key={c.category_id} className="row">
                  <div className="grow">
                    <div className="ellipsis">{categories.get(c.category_id)?.name ?? 'Без категории'}</div>
                    <div className="sub">{monthsLine(f.months, c.months, cur)}</div>
                  </div>
                  <span className="num strong">{approx(c.sum, cur)}</span>
                </div>
              ))
            ) : (
              <div className="row sub">Посчитаем по вашим тратам, когда наберётся два полных месяца учёта.</div>
            )}
          </div>
          {full && <p className="sub fc-note">Середина прошлых месяцев: разовая покупка не раздувает прогноз. Траты, записанные платежами, и категории платежей здесь не считаются — они уже в обязательных.</p>}
        </section>

        <div className="fc-total">
          <span className="k">{!full ? 'Обязательные' : income <= 0 ? 'Расходы' : left >= 0 ? 'Останется' : 'Не хватит'}</span>
          <span className={`num ${full && income > 0 && left < 0 ? 'fc-over' : ''}`}>
            {!full ? formatMoney(f.expenseSum, cur) : income <= 0 ? approx(spend, cur) : approx(Math.abs(left), cur)}
          </span>
        </div>
      </div>
    </Sheet>
  )
}
