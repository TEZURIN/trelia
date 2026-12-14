// Иконка категории по имени (карта имён — icons.ts).
import { Ellipsis } from 'lucide-react'

import { ICONS } from './icons'

export function CategoryIcon({ icon, size = 20 }: { icon: string; size?: number }) {
  const I = ICONS[icon] ?? Ellipsis
  return <I size={size} aria-hidden />
}
