// Вкладки нижней панели из общих настроек (components/nav.ts).
import type { Notebook } from '../notes/model'
import { SETTINGS_ID } from '../money/palette'
import { save, useObject, useObjects } from '../store'
import type { Project } from '../tasks/lists'
import { type NavLookup, type NavTab, TODAY_TAB, cleanTabs, resolveTab } from './nav'

export function useNavTabs(): { keys: string[]; tabs: NavTab[]; look: NavLookup; setKeys: (keys: string[]) => void } {
  const settings = useObject<{ id: string; nav_tabs?: unknown }>(SETTINGS_ID)
  const projects = useObjects<Project>('project') ?? []
  const notebooks = useObjects<Notebook>('notebook') ?? []
  const look: NavLookup = {
    projects: new Map(projects.filter((p) => !p.archived).map((p) => [p.id, p])),
    notebooks: new Map(notebooks.map((b) => [b.id, b])),
  }
  // Удалённый проект или блокнот выпадает из панели и не занимает место.
  const tabs = cleanTabs(settings?.nav_tabs)
    .map((k) => resolveTab(k, look))
    .filter((t): t is NavTab => !!t)
  return {
    keys: tabs.map((t) => t.key),
    tabs: [TODAY_TAB, ...tabs],
    look,
    setKeys: (keys) => void save('settings', SETTINGS_ID, { nav_tabs: keys }),
  }
}
