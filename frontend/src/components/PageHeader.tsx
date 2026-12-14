import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'

import type { HelpId } from '../help/content'
import { HelpButton } from '../help/HelpButton'
import { useSession } from '../session'

/** help — раздел справки: «?» в шапке открывает «Как пользоваться» (help/HelpButton.tsx). */
export function PageHeader({ title, sub, actions, help }: { title: string; sub?: ReactNode; actions?: ReactNode; help?: HelpId }) {
  const s = useSession()
  const letter = s.status === 'in' ? s.session.email.slice(0, 1).toUpperCase() : '·'
  return (
    <header className="page-head">
      <div className="grow">
        <h1>{title}</h1>
        {sub && <div className="page-sub">{sub}</div>}
      </div>
      <div className="page-actions">
        {actions}
        {help && <HelpButton id={help} />}
        <Link to="/search" className="icon-btn" aria-label="Поиск">
          <Search size={20} />
        </Link>
        <Link to="/settings" className="avatar" aria-label="Профиль и настройки">
          {letter}
        </Link>
      </div>
    </header>
  )
}
