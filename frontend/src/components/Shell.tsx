// Оболочка: содержимое прокручивается под плавающей стеклянной капсулой (вариант В, SPEC.md 3).
// На широком экране та же навигация — колонкой слева. Вкладки после «Сегодня» — свои (вариант Д, nav.ts).
import { Suspense, useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus } from 'lucide-react'

import { type QuickKind } from '../quick/parse'
import { type Shared, nextShare } from '../share/inbox'
import { ShareSheet } from '../share/ShareSheet'
import { useTaskBadge } from '../tasks/badge'
import { toast } from '../toast'
import { activeTab } from './nav'
import { tabIcon } from './navIcon'
import { QuickAddSheet, type QuickAddStart } from './QuickAddSheet'
import { useNavTabs } from './useNavTabs'

const ADD_KINDS: QuickKind[] = ['expense', 'income', 'task', 'note']

export function Shell() {
  const [adding, setAdding] = useState(false)
  const [start, setStart] = useState<QuickAddStart | undefined>()
  const [shared, setShared] = useState<Shared | null>(null)
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { pathname, search, key: locationKey } = useLocation()
  useTaskBadge()

  const openAdd = (s?: QuickAddStart) => {
    setStart(s)
    setAdding(true)
  }

  // Ярлык на иконке (манифест shortcuts): /?add=expense|income|task|note|1 — сразу лист «Добавить».
  // «Поделиться» (share-sw.js): /?share=<id> — присланное ждёт в кэше; проверяем и при каждом запуске:
  // если присланное пришло до входа (экран входа, блокировка), оно покажется после.
  const addParam = params.get('add')
  const shareParam = params.get('share')
  const [addSeen, setAddSeen] = useState<string | null>(null)
  if (addParam !== null && addSeen !== locationKey) {
    setAddSeen(locationKey)
    openAdd({ kind: ADD_KINDS.find((k) => k === addParam) })
  }
  useEffect(() => {
    if (addParam === null && shareParam === null) return
    if (shareParam === 'failed') toast('Не удалось принять присланное — попробуйте ещё раз', { tone: 'error' })
    const next = new URLSearchParams(params)
    next.delete('add')
    next.delete('share')
    setParams(next, { replace: true })
  }, [addParam, shareParam, params, setParams])
  useEffect(() => {
    let alive = true
    void nextShare().then((s) => alive && s && setShared(s))
    return () => {
      alive = false
    }
  }, [shareParam])

  const { tabs } = useNavTabs()
  const active = activeTab(tabs, pathname, search)
  // С клавиатуры: «/» или Ctrl/⌘+K — поиск (как в почте и редакторах). Не мешаем набору в полях.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
      const combo = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
      if (combo || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault()
        navigate('/search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])
  return (
    <div className="shell">
      <main className="shell-main">
        <Suspense fallback={<div className="page" aria-busy="true" />}>
          <Outlet context={{ openQuickAdd: (s?: QuickAddStart) => openAdd(s) } satisfies ShellContext} />
        </Suspense>
      </main>
      <nav className="dock" aria-label="Разделы">
        <div className="capsule" style={{ '--tabs': tabs.length } as React.CSSProperties}>
          {tabs.map((t) => {
            const Icon = tabIcon(t)
            const on = t.key === active
            return (
              <Link key={t.key} to={t.to} className={on ? 'tab active' : 'tab'} aria-current={on ? 'page' : undefined}>
                <Icon size={22} aria-hidden />
                <span>{t.label}</span>
              </Link>
            )
          })}
        </div>
        <button className="plus" aria-label="Добавить" onClick={() => openAdd()}>
          <Plus size={26} strokeWidth={2.4} aria-hidden />
        </button>
      </nav>
      <QuickAddSheet open={adding} onClose={() => setAdding(false)} start={start} />
      <ShareSheet
        shared={shared}
        onClose={() => {
          setShared(null)
          // Прислали несколько раз подряд — следующее.
          void nextShare().then((s) => s && setShared(s))
        }}
        onQuickAdd={(text) => openAdd({ text })}
      />
    </div>
  )
}

export type ShellContext = { openQuickAdd: (start?: QuickAddStart) => void }
