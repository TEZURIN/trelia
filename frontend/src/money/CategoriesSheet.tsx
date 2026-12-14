// Категории (SPEC.md 2.3): готовый набор + свои — название, иконка, цвет; порядок стрелками;
// использованную категорию можно только скрыть (операции и расходы за прошлые периоды не ломаются).
import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, CircleCheck, EyeOff, Plus } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { Field } from '../components/fields'
import { newId, removeObj, save, useObjects } from '../store'
import { toast } from '../toast'
import type { Task } from '../tasks/lists'
import { canDelete, moveCategory } from './categories'
import { CategoryIcon } from './CategoryIcon'
import { ICON_NAMES } from './icons'
import { SLOTS, slotVar } from './palette'
import type { Category, CategoryKind, Txn } from './stats'

const ICON_LABEL: Record<string, string> = {
  'shopping-cart': 'Тележка', 'shopping-bag': 'Пакет', coffee: 'Кофе', utensils: 'Еда', pizza: 'Пицца', wine: 'Вино', beer: 'Пиво',
  bus: 'Автобус', car: 'Машина', fuel: 'Бензин', 'train-front': 'Поезд', plane: 'Самолёт', bike: 'Велосипед', house: 'Дом',
  lightbulb: 'Свет', droplet: 'Вода', wrench: 'Ремонт', sofa: 'Мебель', wifi: 'Интернет', smartphone: 'Телефон', tv: 'Телевизор',
  'heart-pulse': 'Здоровье', pill: 'Лекарства', stethoscope: 'Врач', dumbbell: 'Спорт', scissors: 'Стрижка', sparkles: 'Красота',
  film: 'Кино', 'gamepad-2': 'Игры', music: 'Музыка', 'book-open': 'Книги', ticket: 'Билеты', 'tree-palm': 'Отпуск', cigarette: 'Сигареты',
  gift: 'Подарок', 'flower-2': 'Цветы', shirt: 'Одежда', 'paw-print': 'Питомцы', baby: 'Дети', 'graduation-cap': 'Учёба',
  briefcase: 'Работа', laptop: 'Ноутбук', percent: 'Проценты', 'hand-coins': 'Деньги', 'piggy-bank': 'Копилка', landmark: 'Банк',
  receipt: 'Чек', ellipsis: 'Другое',
}
const COLORS = [...SLOTS, 'gray'] as const

type View = { mode: 'list' } | { mode: 'edit'; category?: Category }

export function CategoriesSheet({
  open,
  onClose,
  initialKind = 'expense',
  startNew = false,
  onCreated,
  space = '',
}: {
  open: boolean
  onClose: () => void
  /** Чьи категории: '' — личные, id группы — группы (SPEC.md 5.9). */
  space?: string
  initialKind?: CategoryKind
  /** Сразу открыть форму новой категории (из формы операции). */
  startNew?: boolean
  onCreated?: (id: string) => void
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Категории">
      {open && <Categories initialKind={initialKind} startNew={startNew} onCreated={onCreated} onClose={onClose} space={space} />}
    </Sheet>
  )
}

function Categories({ initialKind, startNew, onCreated, onClose, space }: { initialKind: CategoryKind; startNew: boolean; onCreated?: (id: string) => void; onClose: () => void; space: string }) {
  const all = (useObjects<Category>('category') ?? []).filter((c) => c._space === space)
  const txns = useObjects<Txn>('txn') ?? []
  const tasks = useObjects<Task>('task') ?? []
  const [kind, setKind] = useState<CategoryKind>(initialKind)
  const [view, setView] = useState<View>(startNew ? { mode: 'edit' } : { mode: 'list' })
  const list = all.filter((c) => c.kind === kind).sort((a, b) => a.order - b.order)

  if (view.mode === 'edit') {
    const c = view.category
    return (
      <CategoryForm
        key={c?.id ?? 'new'}
        category={c}
        kind={kind}
        space={space}
        nextOrder={Math.max(-1, ...all.map((x) => x.order)) + 1}
        deletable={!!c && canDelete(c.id, txns, tasks)}
        onDone={(id) => {
          if (!c && onCreated && id) {
            onCreated(id)
            onClose()
          } else setView({ mode: 'list' })
        }}
      />
    )
  }

  const move = (id: string, dir: -1 | 1) => {
    for (const ch of moveCategory(all, id, dir)) void save('category', ch.id, { order: ch.order })
  }

  return (
    <div className="stack">
      <div className="seg" role="tablist" aria-label="Вид категорий">
        {(['expense', 'income'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>
            {k === 'expense' ? 'Расходы' : 'Доходы'}
          </button>
        ))}
      </div>
      <div className="card">
        {list.map((c, i) => (
          <div key={c.id} className={`row cat-row${c.archived ? ' archived' : ''}`}>
            <button className="cat-row-main" onClick={() => setView({ mode: 'edit', category: c })}>
              <span className="cat-ico sm" style={{ background: slotVar(c.color) }}>
                <CategoryIcon icon={c.icon} size={18} />
              </span>
              <span className="grow ellipsis">{c.name}</span>
              {c.archived && (
                <span className="sub">
                  <EyeOff size={14} aria-hidden /> скрыта
                </span>
              )}
              <ChevronRight size={18} className="faint" aria-hidden />
            </button>
            <button className="icon-btn icon-btn-sm" aria-label={`«${c.name}» выше`} disabled={i === 0} onClick={() => move(c.id, -1)}>
              <ArrowUp size={16} />
            </button>
            <button className="icon-btn icon-btn-sm" aria-label={`«${c.name}» ниже`} disabled={i === list.length - 1} onClick={() => move(c.id, 1)}>
              <ArrowDown size={16} />
            </button>
          </div>
        ))}
        <button className="add-row" onClick={() => setView({ mode: 'edit' })}>
          <Plus size={18} aria-hidden /> Новая категория
        </button>
      </div>
      <p className="muted small">Первые шесть показываются в форме операции в первом ряду. Категорию с операциями можно скрыть — история останется.</p>
    </div>
  )
}

function CategoryForm({
  category,
  kind,
  space,
  nextOrder,
  deletable,
  onDone,
}: {
  category?: Category
  kind: CategoryKind
  space: string
  nextOrder: number
  deletable: boolean
  onDone: (id?: string) => void
}) {
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? 'ellipsis')
  const [color, setColor] = useState<string>(category?.color ?? SLOTS[nextOrder % SLOTS.length])
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Как назвать категорию?')
    const id = category?.id ?? newId()
    await save('category', id, category ? { name: name.trim(), icon, color } : { name: name.trim(), icon, color, kind, order: nextOrder, archived: false }, category ? {} : { space })
    toast(category ? 'Категория сохранена' : `Категория «${name.trim()}» добавлена`)
    onDone(id)
  }

  return (
    <form className="stack" onSubmit={submit}>
      <div className="cat-preview">
        <span className="cat-ico" style={{ background: slotVar(color) }}>
          <CategoryIcon icon={icon} size={22} />
        </span>
        <span className="strong">{name.trim() || 'Новая категория'}</span>
        <span className="sub">{kind === 'expense' ? 'расход' : 'доход'}</span>
      </div>
      <Field label="Название" value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, Кофейни" autoFocus={!category} maxLength={40} />
      <div className="field">
        <span className="field-label">Цвет</span>
        <div className="swatches" role="radiogroup" aria-label="Цвет">
          {COLORS.map((c) => (
            <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c === 'gray' ? 'серый' : c} className="swatch" style={{ background: slotVar(c) }} onClick={() => setColor(c)}>
              {color === c && <CircleCheck size={16} aria-hidden />}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Иконка</span>
        <div className="icon-grid" role="radiogroup" aria-label="Иконка">
          {ICON_NAMES.map((n) => (
            <button type="button" key={n} role="radio" aria-checked={icon === n} aria-label={ICON_LABEL[n] ?? n} className="icon-pick" onClick={() => setIcon(n)}>
              <CategoryIcon icon={n} size={20} />
            </button>
          ))}
        </div>
      </div>
      {error && <p className="form-error">{error}</p>}
      <button className="btn btn-primary btn-block">{category ? 'Сохранить' : 'Добавить категорию'}</button>
      {category &&
        (deletable ? (
          <button
            type="button"
            className="btn btn-ghost btn-block danger-text"
            onClick={() => {
              void removeObj(category.id)
              toast(`Категория «${category.name}» удалена`, { action: { label: 'Отменить', onClick: () => void save('category', category.id, { deleted: false }) } })
              onDone()
            }}
          >
            Удалить категорию
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              void save('category', category.id, { archived: !category.archived })
              toast(category.archived ? 'Категория снова в списке' : 'Категория скрыта — операции по ней остались')
              onDone()
            }}
          >
            {category.archived ? 'Показывать снова' : 'Скрыть (по ней есть операции)'}
          </button>
        ))}
      <button type="button" className="btn btn-ghost btn-block" onClick={() => onDone()}>
        Назад к списку
      </button>
    </form>
  )
}
