// Категории и цвета. Цвет категории — «слот» палитры, проверенной скиллом dataviz
// (scripts/validate_palette.js: светлая тема на #ffffff и тёмная на #1b2122 — все проверки пройдены).
// В CSS у каждого слота свой оттенок для дня и ночи (--c-<слот>, money.css).
import type { Category } from './stats'

/** Порядок слотов — тот, на котором проверена различимость соседних цветов. */
export const SLOTS = ['blue', 'orange', 'aqua', 'yellow', 'magenta', 'green', 'violet', 'red'] as const
export type Slot = (typeof SLOTS)[number] | 'gray'
export const slotVar = (c: string) => `var(--c-${SLOTS.includes(c as never) ? c : 'gray'})`
export const slotIndex = (c: string) => {
  const i = SLOTS.indexOf(c as never)
  return i < 0 ? SLOTS.length : i
}

// Набор по умолчанию. id постоянные: если два устройства впервые запустятся одновременно,
// они создадут одни и те же объекты, и синхронизация их сольёт, а не продублирует.
const cid = (n: number) => `c0000000-0000-7000-8000-${String(n).padStart(12, '0')}`
type Def = Omit<Category, 'id' | 'order'>
const EXPENSE: Def[] = [
  { name: 'Продукты', kind: 'expense', icon: 'shopping-cart', color: 'green' },
  { name: 'Кафе', kind: 'expense', icon: 'coffee', color: 'orange' },
  { name: 'Транспорт', kind: 'expense', icon: 'bus', color: 'blue' },
  { name: 'Дом', kind: 'expense', icon: 'house', color: 'violet' },
  { name: 'Здоровье', kind: 'expense', icon: 'heart-pulse', color: 'red' },
  { name: 'Связь', kind: 'expense', icon: 'wifi', color: 'aqua' },
  { name: 'Досуг', kind: 'expense', icon: 'film', color: 'yellow' },
  { name: 'Подарки', kind: 'expense', icon: 'gift', color: 'magenta' },
  { name: 'Одежда', kind: 'expense', icon: 'shirt', color: 'violet' },
  { name: 'Питомцы', kind: 'expense', icon: 'paw-print', color: 'orange' },
  { name: 'Учёба', kind: 'expense', icon: 'graduation-cap', color: 'blue' },
  { name: 'Другое', kind: 'expense', icon: 'ellipsis', color: 'gray' },
]
const INCOME: Def[] = [
  { name: 'Зарплата', kind: 'income', icon: 'briefcase', color: 'green' },
  { name: 'Подработка', kind: 'income', icon: 'laptop', color: 'blue' },
  { name: 'Проценты', kind: 'income', icon: 'percent', color: 'aqua' },
  { name: 'Подарки', kind: 'income', icon: 'gift', color: 'magenta' },
  { name: 'Другое', kind: 'income', icon: 'ellipsis', color: 'gray' },
]
export const DEFAULT_CATEGORIES: Category[] = [...EXPENSE, ...INCOME].map((c, i) => ({ ...c, id: cid(i + 1), order: i }))

export const SETTINGS_ID = '5e770000-0000-7000-8000-000000000001'
export const DEFAULT_ACCOUNT_ID = 'acc00000-0000-7000-8000-000000000001'

