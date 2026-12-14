// Настройка нижней панели (вариант Д): «Сегодня» всегда первая, дальше — до четырёх своих вкладок.
// Порядок — стрелками (как у категорий), изменения сохраняются сразу и приходят на все устройства.
import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowUp, BookMarked, Folder, Hash, Inbox, Plus, Sun, X } from 'lucide-react'

import type { Note } from '../notes/model'
import { slotVar } from '../money/palette'
import { useObjects } from '../store'
import type { Task } from '../tasks/lists'
import { DEFAULT_TABS, INBOX, MAX_TABS, SECTIONS, SECTION_LABEL, type TabKind, moveTab } from './nav'
import { tabIcon } from './navIcon'
import { Sheet } from './Sheet'
import { useNavTabs } from './useNavTabs'

const KIND_NOTE: Partial<Record<TabKind, string>> = { project: 'проект', notebook: 'блокнот', tag: 'тег' }
type Pick = 'project' | 'notebook' | 'tag'

export function NavSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Нижняя панель">
      {open && <NavEditor />}
    </Sheet>
  )
}

function NavEditor() {
  const { keys, tabs, look, setKeys } = useNavTabs()
  const [pick, setPick] = useState<Pick | null>(null)
  const tags = useTagList()
  const own = tabs.slice(1)
  const full = keys.length >= MAX_TABS
  const add = (key: string) => {
    if (!keys.includes(key) && !full) setKeys([...keys, key])
    setPick(null)
  }

  if (pick) {
    const options: { key: string; label: string; icon: React.ReactNode }[] =
      pick === 'project'
        ? [
            { key: `project:${INBOX}`, label: 'Входящие', icon: <Inbox size={20} className="row-icon" aria-hidden /> },
            ...[...look.projects]
              .sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0))
              .map(([id, p]) => ({ key: `project:${id}`, label: p.name, icon: <span className="dot" style={{ background: slotVar(p.color ?? 'gray') }} aria-hidden /> })),
          ]
        : pick === 'notebook'
          ? [...look.notebooks].map(([id, b]) => ({ key: `notebook:${id}`, label: b.name, icon: <BookMarked size={20} className="row-icon" aria-hidden /> }))
          : tags.map(([t]) => ({ key: `tag:${t}`, label: `#${t}`, icon: <Hash size={20} className="row-icon" aria-hidden /> }))
    const free = options.filter((o) => !keys.includes(o.key))
    return (
      <div className="stack">
        <button className="link-btn back" onClick={() => setPick(null)}>
          <ArrowLeft size={18} aria-hidden /> Нижняя панель
        </button>
        {free.length ? (
          <div className="card">
            {free.map((o) => (
              <button key={o.key} className="row" onClick={() => add(o.key)}>
                {o.icon}
                <span className="grow ellipsis">{o.label}</span>
                <Plus size={18} className="faint" aria-hidden />
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">Все {pick === 'project' ? 'проекты' : pick === 'notebook' ? 'блокноты' : 'теги'} уже в панели.</p>
        )}
      </div>
    )
  }

  const sections = SECTIONS.filter((s) => !keys.includes(s))
  const changed = keys.join() !== DEFAULT_TABS.join()
  return (
    <div className="stack">
      <div className="card" role="list" aria-label="Вкладки">
        <div className="row" role="listitem">
          <Sun size={20} className="row-icon" aria-hidden />
          <span className="grow">
            Сегодня <span className="sub">· всегда первая</span>
          </span>
        </div>
        {own.map((t, i) => {
          const Icon = tabIcon(t)
          return (
            <div key={t.key} className="row nav-row" role="listitem">
              <Icon size={20} className="row-icon" aria-hidden />
              <span className="grow ellipsis">
                {t.kind === 'tag' ? `#${t.label}` : t.label}
                {KIND_NOTE[t.kind] && <span className="sub"> · {KIND_NOTE[t.kind]}</span>}
              </span>
              <button className="icon-btn icon-btn-sm" aria-label={`«${t.label}» выше`} disabled={i === 0} onClick={() => setKeys(moveTab(keys, t.key, -1))}>
                <ArrowUp size={16} />
              </button>
              <button className="icon-btn icon-btn-sm" aria-label={`«${t.label}» ниже`} disabled={i === own.length - 1} onClick={() => setKeys(moveTab(keys, t.key, 1))}>
                <ArrowDown size={16} />
              </button>
              <button className="icon-btn icon-btn-sm" aria-label={`Убрать «${t.label}»`} disabled={own.length <= 1} onClick={() => setKeys(keys.filter((k) => k !== t.key))}>
                <X size={16} />
              </button>
            </div>
          )
        })}
      </div>

      {full ? (
        <p className="muted small">В панели уже {MAX_TABS + 1} вкладок — больше не поместится на телефоне. Уберите одну, чтобы добавить другую.</p>
      ) : (
        <>
          <h3 className="sec-title">Можно добавить</h3>
          <div className="chips-wrap">
            {sections.map((s) => (
              <button key={s} className="chip" onClick={() => add(s)}>
                <Plus size={15} aria-hidden /> {SECTION_LABEL[s]}
              </button>
            ))}
            <button className="chip" onClick={() => setPick('project')}>
              <Folder size={15} aria-hidden /> Проект…
            </button>
            {look.notebooks.size > 0 && (
              <button className="chip" onClick={() => setPick('notebook')}>
                <BookMarked size={15} aria-hidden /> Блокнот…
              </button>
            )}
            {tags.length > 0 && (
              <button className="chip" onClick={() => setPick('tag')}>
                <Hash size={15} aria-hidden /> Тег…
              </button>
            )}
          </div>
        </>
      )}
      <p className="muted small">Убранный раздел не пропадает: он открывается из профиля. Настройка общая для всех ваших устройств.</p>
      {changed && (
        <button className="btn btn-ghost btn-block" onClick={() => setKeys([...DEFAULT_TABS])}>
          Вернуть как было
        </button>
      )}
    </div>
  )
}

/** Теги из задач, заметок и операций — частые первыми. */
function useTagList(): [string, number][] {
  const tasks = useObjects<Task>('task') ?? []
  const notes = useObjects<Note>('note') ?? []
  const txns = useObjects<{ id: string; tags?: string[] }>('txn') ?? []
  const count = new Map<string, number>()
  for (const x of [...tasks.filter((t) => !t.done_at), ...notes, ...txns]) for (const t of x.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
