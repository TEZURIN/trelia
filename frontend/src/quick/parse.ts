// Быстрый ввод (SPEC.md 2.4.1): разбор фразы правилами на устройстве, без облачного ИИ.
// «кофе 250» → расход, «+50000 зарплата» → доход, «завтра в 9 позвонить врачу !1 #здоровье» → задача,
// «интернет 600 каждое 5 число» → регулярный платёж, несколько строк или длинный текст → заметка.
// Подсказки из исправлений пользователя (parse_hint) важнее встроенных правил — см. hints.ts.
import { currencyDigits } from '../money/currency'
import type { Category, CategoryKind } from '../money/stats'
import type { Priority, Project } from '../tasks/lists'
import { type Recurrence, addDays, weekday } from '../tasks/recur'
import { type ParseHint, bestCategoryHint, typeHint } from './hints'

export type QuickKind = 'expense' | 'income' | 'task' | 'note'
export type ParseCtx = { today: string; mainCurrency: string; categories: Category[]; projects: Project[]; hints: ParseHint[]; now: number }
export type Parsed = {
  kind: QuickKind
  /** Откуда тип: встроенные правила или выученное исправление. */
  kindFrom: 'rules' | 'learned'
  title: string
  /** Для заметки — текст после первой строки. */
  body?: string
  amount?: number
  currency?: string
  /** Сумма со знаком «+» — явный доход. */
  plus?: boolean
  category_id?: string
  categoryFrom?: 'slash' | 'learned' | 'rules'
  project_id?: string
  tags: string[]
  priority: Priority
  due_date?: string
  due_time?: string
  recurrence?: Recurrence
  /** Ключевое слово фразы (основа первого слова названия) — на нём учатся исправления типа. */
  keyword?: string
  /** Само ключевое слово в нижнем регистре. */
  word?: string
  /** Основы всех слов названия — для исправлений категории. */
  stems: string[]
}

const L = '\\p{L}'
/** Граница слова для кириллицы (\b в JS понимает только латиницу). */
const B = `(?<![${L}\\d])`
const E = `(?![${L}\\d])`
const re = (s: string, f = 'iu') => new RegExp(s, f)

const LONG_NOTE = 90

// ---------- слова ----------

const ENDINGS = /(ами|ями|ого|его|ому|ему|ыми|ими|ой|ей|ом|ем|ах|ях|ам|ям|ую|юю|ая|яя|ое|ее|ые|ие|ий|ый|ов|ев|а|я|о|е|у|ю|ы|и|ь|й)$/u
/** Грубая основа слова: «шаурма» и «шаурму» → «шаурм». Хватает, чтобы узнавать слово в разных падежах. */
export function stem(word: string): string {
  const w = word.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d-]/gu, '')
  const cut = w.replace(ENDINGS, '')
  return cut.length >= 3 ? cut : w
}
const STOP = new Set(['в', 'во', 'на', 'за', 'и', 'с', 'со', 'к', 'по', 'для', 'от', 'до', 'у', 'о', 'об', 'из'])
const words = (s: string) => s.split(/[^\p{L}\d-]+/u).filter((w) => w && !STOP.has(w.toLowerCase()) && !/^\d+$/.test(w))

// Встроенные слова для категорий по умолчанию (по названию: свои категории с тем же именем тоже подхватятся).
const BUILTIN: [CategoryKind, string, string[]][] = [
  ['expense', 'Кафе', ['коф', 'кафе', 'ресторан', 'обед', 'ужин', 'завтрак', 'пицц', 'бургер', 'латте', 'капучин', 'бар', 'столов', 'суши', 'роллы']],
  ['expense', 'Продукты', ['продукт', 'магазин', 'пятерочк', 'перекрест', 'ашан', 'лент', 'хлеб', 'молок', 'овощ', 'фрукт', 'супермаркет', 'вкусвилл', 'магнит']],
  ['expense', 'Транспорт', ['такси', 'метро', 'автобус', 'бензин', 'заправк', 'парковк', 'электричк', 'проезд', 'каршеринг', 'трамва', 'поезд', 'билет']],
  ['expense', 'Дом', ['квартир', 'коммунал', 'жкх', 'аренд', 'мебел', 'свет', 'электричеств', 'вод', 'газ']],
  ['expense', 'Здоровье', ['аптек', 'лекарств', 'врач', 'стоматолог', 'анализ', 'клиник', 'витамин']],
  ['expense', 'Связь', ['интернет', 'телефон', 'мобильн', 'связь', 'сотов', 'симк']],
  ['expense', 'Досуг', ['кино', 'театр', 'концерт', 'игр', 'подписк', 'книг', 'музе', 'выставк']],
  ['expense', 'Подарки', ['подар', 'цвет']],
  ['expense', 'Одежда', ['одежд', 'обув', 'куртк', 'джинс', 'футболк', 'кроссовк', 'плать']],
  ['expense', 'Питомцы', ['корм', 'ветеринар', 'ветклиник', 'груминг', 'наполнител']],
  ['expense', 'Учёба', ['курс', 'учеб', 'репетитор', 'учебник']],
  ['income', 'Зарплата', ['зарплат', 'зп', 'аванс', 'преми', 'оклад']],
  ['income', 'Подработка', ['подработк', 'фриланс', 'заказ', 'гонорар']],
  ['income', 'Проценты', ['процент', 'кешбэк', 'кэшбэк', 'кешбек', 'дивиденд']],
]

function builtinCategory(stems: string[], categories: Category[]): Category | undefined {
  for (const s of stems)
    for (const [kind, name, keys] of BUILTIN)
      if (keys.some((k) => s.startsWith(k) || (k.length > s.length && k.startsWith(s) && s.length >= 4))) {
        const c = categories.find((x) => x.kind === kind && x.name === name)
        if (c) return c
      }
  return undefined
}

// ---------- даты ----------

const WEEKDAYS: [RegExp, number][] = [
  [/^(пн|понедельник)/, 1],
  [/^(вт|вторник)/, 2],
  [/^(ср|сред)/, 3],
  [/^(чт|четверг)/, 4],
  [/^(пт|пятниц)/, 5],
  [/^(сб|суббот)/, 6],
  [/^(вс|воскресень)/, 7],
]
const WD = '(пн|вт|ср|чт|пт|сб|вс|понедельник|вторник|сред[ау]|четверг|пятниц[ау]|суббот[ау]|воскресенье)'
const dayNum = (w: string) => WEEKDAYS.find(([r]) => r.test(w.toLowerCase()))![1]
/** Ближайший такой день недели после сегодняшнего (или сегодня, если allowToday). */
function nextWeekday(today: string, d: number, allowToday = false): string {
  for (let i = allowToday ? 0 : 1; i <= 7; i++) if (weekday(addDays(today, i)) === d) return addDays(today, i)
  return today
}
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'ма', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']
const MON = '(янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)[\\p{L}]*\\.?'
const pad = (n: number) => String(n).padStart(2, '0')
function dateOf(today: string, day: number, month: number): string | undefined {
  let y = Number(today.slice(0, 4))
  const mk = (yy: number) => `${yy}-${pad(month + 1)}-${pad(day)}`
  const ok = (s: string) => new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s
  if (!ok(mk(y))) return undefined
  if (mk(y) < today) y++
  return ok(mk(y)) ? mk(y) : undefined
}
/** Ближайшее N-е число месяца, начиная с сегодня (31 в коротком месяце — последний день). */
function nextMonthDay(today: string, day: number): string {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7)) - 1
  const at = (yy: number, mm: number) => {
    const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate()
    return new Date(Date.UTC(yy, mm, Math.min(day, last))).toISOString().slice(0, 10)
  }
  const cur = at(y, m)
  return cur >= today ? cur : at(m === 11 ? y + 1 : y, (m + 1) % 12)
}

// ---------- деньги ----------

const CUR: [RegExp, string][] = [
  [/^(₽|р\.?|руб\.?|рубл\p{L}*|rub)$/iu, 'RUB'],
  [/^(\$|usd|долл\p{L}*|бакс\p{L}*)$/iu, 'USD'],
  [/^(€|eur|евро)$/iu, 'EUR'],
]
const curCode = (s: string | undefined) => (s ? CUR.find(([r]) => r.test(s))?.[1] : undefined)
// Число: «35000», «35 000» (тысячи через пробел, в т.ч. неразрывный — так копируются суммы из банка), «349,50».
const AMOUNT = re(`(^|\\s)(\\+)?([$€₽])?((?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?)(\\s?(?:к|k|тыс\\.?))?(?:\\s?(₽|р\\.?|руб\\.?|рубл\\p{L}*|rub|\\$|usd|долл\\p{L}*|бакс\\p{L}*|€|eur|евро))?(?=\\s|$|[,.;!?])`)

// ---------- разбор ----------

export function parseQuick(input: string, ctx: ParseCtx): Parsed {
  const text = input.replace(/\r/g, '').trim()
  const lines = text.split('\n').filter((l) => l.trim())
  if (lines.length > 1) {
    const title = lines[0].replace(/^#+\s+/, '').trim()
    return { kind: 'note', kindFrom: 'rules', title, body: text.slice(text.indexOf('\n') + 1).trim(), tags: [], priority: 4, stems: [] }
  }

  let s = ` ${text} `
  const cut = (r: RegExp, fn: (...m: string[]) => boolean | void) => {
    s = s.replace(r, (...m: string[]) => (fn(...m) === false ? m[0] : ' '))
  }
  const p: Parsed = { kind: 'task', kindFrom: 'rules', title: '', tags: [], priority: 4, stems: [] }

  // #теги, !приоритет, /проект или /категория
  cut(re(`${B}#([\\p{L}\\d_-]+)`, 'giu'), (_, t) => void (p.tags.includes(t.toLowerCase()) || p.tags.push(t.toLowerCase())))
  cut(re(`(^|\\s)!([1-4])${E}`, 'u'), (_, _sp, n) => void (p.priority = Number(n) as Priority))
  cut(re(`(^|\\s)\\/([\\p{L}\\d_-]+)`, 'giu'), (_, _sp, w) => {
    const k = w.toLowerCase().replace(/ё/g, 'е')
    const norm = (n: string) => n.toLowerCase().replace(/ё/g, 'е')
    const proj = ctx.projects.find((x) => norm(x.name) === k) ?? ctx.projects.find((x) => norm(x.name).startsWith(k))
    if (proj) return void (p.project_id ??= proj.id)
    const c = ctx.categories.find((x) => norm(x.name) === k) ?? ctx.categories.find((x) => norm(x.name).startsWith(k))
    if (c) {
      p.category_id ??= c.id
      p.categoryFrom = 'slash'
      return
    }
    return false
  })

  // Повторы — до дат: «каждое 5 число» не должно стать датой или суммой.
  let monthlyFromDue = false
  cut(re(`${B}(каждый\\s+день|ежедневно)${E}`), () => void (p.recurrence = { kind: 'daily' }))
  cut(re(`${B}(каждую\\s+неделю|еженедельно)${E}`), () => void (p.recurrence = { kind: 'weekly', days: [] }))
  cut(re(`${B}(каждый\\s+месяц|ежемесячно)${E}`), () => void ((p.recurrence = { kind: 'monthly', day: 0 }), (monthlyFromDue = true)))
  cut(re(`${B}(каждый\\s+год|ежегодно)${E}`), () => void (p.recurrence = { kind: 'yearly' }))
  cut(re(`${B}кажд(?:ое|ый)\\s+(\\d{1,2})(?:-?(?:е|го|ое))?\\s+числ\\p{L}*`), (_, d) => {
    if (Number(d) < 1 || Number(d) > 31) return false
    p.recurrence = { kind: 'monthly', day: Number(d) }
  })
  cut(re(`${B}(\\d{1,2})(?:-?(?:е|го|ое))?\\s+числа\\s+каждого\\s+месяца${E}`), (_, d) => {
    if (Number(d) < 1 || Number(d) > 31) return false
    p.recurrence = { kind: 'monthly', day: Number(d) }
  })
  cut(re(`${B}кажд(?:ый|ую|ое)\\s+${WD}${E}`), (_, w) => {
    const d = dayNum(w)
    p.recurrence = { kind: 'weekly', days: p.recurrence?.kind === 'weekly' ? [...p.recurrence.days, d] : [d] }
  })

  // Даты
  cut(re(`${B}(сегодня|завтра|послезавтра)${E}`), (_, w) => {
    const k = w.toLowerCase()
    p.due_date = addDays(ctx.today, k === 'сегодня' ? 0 : k === 'завтра' ? 1 : 2)
  })
  cut(re(`${B}(?:в|во)\\s+${WD}${E}`), (_, w) => void (p.due_date = nextWeekday(ctx.today, dayNum(w))))
  cut(re(`${B}(\\d{1,2})\\s+${MON}(?![\\p{L}])`), (_, d, m) => {
    const i = MONTHS.findIndex((x) => m.toLowerCase().startsWith(x))
    const date = dateOf(ctx.today, Number(d), i)
    if (!date) return false
    p.due_date = date
  })

  // Время: «в 9», «в 18:30», «к 10», «в 7 вечера», просто «18:30»
  cut(re(`${B}(?:в|к)\\s+(\\d{1,2})(?::(\\d{2}))?(?:\\s+(утра|дня|вечера|ночи))?(?![\\d.,:\\p{L}%₽$€])`), (_, h, m = '00', part) => {
    let hh = Number(h)
    if ((part === 'вечера' || part === 'дня') && hh < 12) hh += 12
    if (hh > 23 || Number(m) > 59) return false
    p.due_time = `${pad(hh)}:${m}`
  })
  cut(re(`${B}([01]?\\d|2[0-3]):([0-5]\\d)${E}`), (_, h, m) => void (p.due_time ??= `${pad(Number(h))}:${m}`))

  // Сумма — первое оставшееся число (время и даты уже вырезаны)
  const m = AMOUNT.exec(s)
  if (m) {
    const [whole, lead, plus, curBefore, num, thousand, curAfter] = m
    const currency = curCode(curBefore) ?? curCode(curAfter?.trim()) ?? ctx.mainCurrency
    const value = Number(num.replace(/[ \u00a0\u202f]/g, '').replace(',', '.')) * (thousand ? 1000 : 1)
    // Больше триллиона — не сумма (номер, код), а и точность целых в JS кончается (QA 2026-12-05, №3).
    if (value > 0 && value < 1e12) {
      p.amount = Math.round(value * 10 ** currencyDigits(currency))
      p.currency = currency
      p.plus = !!plus
      s = s.slice(0, m.index) + lead + ' ' + s.slice(m.index + whole.length)
    }
  }

  const title = s.replace(/\s+/g, ' ').replace(/^[\s,.;:–—-]+|[\s,;:–—-]+$/g, '').trim()
  p.title = title.charAt(0).toUpperCase() + title.slice(1)
  const ws = words(title)
  p.stems = ws.map(stem)
  p.keyword = p.stems[0]
  p.word = ws[0]?.toLowerCase()

  // Срок по повтору
  if (p.recurrence) {
    const r = p.recurrence
    if (r.kind === 'daily' || r.kind === 'yearly') p.due_date ??= ctx.today
    if (r.kind === 'yearly') r.day = Number(p.due_date!.slice(8, 10))
    else if (r.kind === 'weekly') {
      if (!r.days.length) r.days = [weekday(p.due_date ?? ctx.today)]
      p.due_date ??= nextWeekday(ctx.today, r.days[0], true)
    } else if (r.kind === 'monthly') {
      if (monthlyFromDue) r.day = Number((p.due_date ?? ctx.today).slice(8, 10))
      p.due_date ??= nextMonthDay(ctx.today, r.day)
    }
  }
  if (p.due_time && !p.due_date) p.due_date = ctx.today

  // Тип по правилам
  const scheduled = !!(p.due_date || p.recurrence || p.priority < 4 || p.project_id)
  const learnedCat = bestCategoryHint(ctx.hints, p.stems, ctx.now)
  const catById = (id?: string) => ctx.categories.find((c) => c.id === id)
  const builtin = builtinCategory(p.stems, ctx.categories)
  if (text.length > LONG_NOTE && !p.amount && !p.recurrence) p.kind = 'note'
  else if (p.amount && !scheduled) p.kind = p.plus || (!p.category_id && (catById(learnedCat)?.kind ?? builtin?.kind) === 'income') || catById(p.category_id)?.kind === 'income' ? 'income' : 'expense'
  else p.kind = 'task'

  // Выученный тип важнее правил (после двух одинаковых исправлений, см. hints.ts)
  const learnedKind = typeHint(ctx.hints, p.keyword, ctx.now)
  if (learnedKind && learnedKind !== p.kind) {
    p.kind = learnedKind
    p.kindFrom = 'learned'
  }
  if (p.kind === 'note') {
    p.title = text
    return p
  }

  // Категория: /категория → выученная → встроенная. Для задач — только если это платёж.
  if (!p.category_id && (p.kind !== 'task' || p.amount)) {
    const want: CategoryKind = p.kind === 'income' ? 'income' : 'expense'
    const learned = catById(learnedCat)
    if (learned && learned.kind === want) {
      p.category_id = learned.id
      p.categoryFrom = 'learned'
    } else {
      const c = builtinCategory(p.stems, ctx.categories.filter((x) => x.kind === want))
      if (c) {
        p.category_id = c.id
        p.categoryFrom = 'rules'
      }
    }
  }
  return p
}
