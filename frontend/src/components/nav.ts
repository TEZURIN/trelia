// Нижняя панель (вариант Д, SPEC.md 3): «Сегодня» всегда первая, остальные вкладки выбирает пользователь —
// разделы, проект, блокнот или тег. Набор хранится в общих настройках (поле nav_tabs) и приходит на все устройства.
// Ключ вкладки — строка: 'tasks' | 'notes' | 'money' | 'project:<id>' | 'notebook:<id>' | 'tag:<тег>'.

export const DEFAULT_TABS = ['tasks', 'notes', 'money']
/** Кроме «Сегодня»: пять вкладок — предел, при котором подписи ещё читаются на узком телефоне. */
export const MAX_TABS = 4
export const SECTIONS = ['tasks', 'notes', 'money'] as const
export type Section = (typeof SECTIONS)[number]
export const SECTION_LABEL: Record<Section, string> = { tasks: 'Задачи', notes: 'Заметки', money: 'Деньги' }
/** Входящие — проект без проекта: задачи, не разложенные по проектам. */
export const INBOX = '__inbox'

export type TabKind = 'today' | Section | 'project' | 'notebook' | 'tag'
export type NavTab = { key: string; kind: TabKind; to: string; label: string; color?: string }

export type NavLookup = {
  projects: Map<string, { name: string; color?: string; order?: number }>
  notebooks: Map<string, { name: string }>
}

/** Сохранённый набор → чистый список ключей: без мусора, повторов и сверх предела. */
export function cleanTabs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_TABS]
  const out: string[] = []
  for (const k of raw) {
    if (typeof k !== 'string' || out.includes(k)) continue
    if (SECTIONS.includes(k as Section) || /^(project|notebook):[\w-]+$/.test(k) || /^tag:\S+$/.test(k)) out.push(k)
  }
  return out.slice(0, MAX_TABS)
}

/** Ключ → вкладка. Проект или блокнот удалён — null (вкладка просто не показывается). */
export function resolveTab(key: string, look: NavLookup): NavTab | null {
  if (SECTIONS.includes(key as Section)) return { key, kind: key as Section, to: `/${key}`, label: SECTION_LABEL[key as Section] }
  const i = key.indexOf(':')
  const kind = key.slice(0, i)
  const ref = key.slice(i + 1)
  if (kind === 'project') {
    if (ref === INBOX) return { key, kind, to: `/tasks?project=${INBOX}`, label: 'Входящие' }
    const p = look.projects.get(ref)
    return p ? { key, kind, to: `/tasks?project=${encodeURIComponent(ref)}`, label: p.name, color: p.color } : null
  }
  if (kind === 'notebook') {
    const b = look.notebooks.get(ref)
    return b ? { key, kind, to: `/notes?book=${encodeURIComponent(ref)}`, label: b.name } : null
  }
  if (kind === 'tag') return { key, kind, to: `/tags/${encodeURIComponent(ref)}`, label: ref }
  return null
}

export const TODAY_TAB: NavTab = { key: 'today', kind: 'today', to: '/', label: 'Сегодня' }

/** Какая вкладка горит на этом адресе: точное совпадение (с параметрами) важнее раздела.
 *  /tasks?project=X — вкладка проекта, если она есть, иначе «Задачи»; «Сегодня» — только на «/». */
export function activeTab(tabs: NavTab[], pathname: string, search: string): string | null {
  const here = decodeURIComponent(pathname) + search
  const exact = tabs.find((t) => decodeURIComponent(t.to) === here)
  if (exact) return exact.key
  const path = decodeURIComponent(pathname)
  const section = tabs.find((t) => t.kind !== 'today' && !t.to.includes('?') && (path === decodeURIComponent(t.to) || path.startsWith(`${decodeURIComponent(t.to)}/`)))
  return section?.key ?? (path === '/' ? 'today' : null)
}

/** Подвинуть вкладку на шаг (−1 — левее/выше, 1 — правее/ниже). */
export function moveTab(tabs: string[], key: string, dir: -1 | 1): string[] {
  const i = tabs.indexOf(key)
  const j = i + dir
  if (i < 0 || j < 0 || j >= tabs.length) return tabs
  const out = [...tabs]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}
