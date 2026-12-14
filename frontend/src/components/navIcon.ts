// Иконки вкладок нижней панели (общие для панели и её настройки).
import { BookMarked, CircleCheck, Folder, Hash, Inbox, type LucideIcon, Notebook, Sun, Wallet } from 'lucide-react'

import { INBOX, type NavTab, type TabKind } from './nav'

const ICON: Record<TabKind, LucideIcon> = {
  today: Sun,
  tasks: CircleCheck,
  notes: Notebook,
  money: Wallet,
  project: Folder,
  notebook: BookMarked,
  tag: Hash,
}
export const tabIcon = (t: Pick<NavTab, 'kind' | 'key'>): LucideIcon => (t.key === `project:${INBOX}` ? Inbox : ICON[t.kind])
