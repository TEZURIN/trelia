// «?» в шапке раздела → лист «Как пользоваться …» с главными карточками и ссылкой на всю справку
// (макет docs/mockups/onboarding.html, вариант 2В). Пока в разделе «?» ни разу не открывали, кнопка подсвечена.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, CircleHelp } from 'lucide-react'

import { Sheet } from '../components/Sheet'
import { saveGuide, useGuideSettings } from '../onboarding/settings'
import { type HelpId, boldParts, helpById, sheetItems } from './content'

export function HelpText({ text }: { text: string }) {
  return (
    <>
      {boldParts(text).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}
    </>
  )
}

export function HelpButton({ id }: { id: HelpId }) {
  const [open, setOpen] = useState(false)
  const settings = useGuideSettings()
  const seen = settings?.help_seen ?? []
  const fresh = !!settings && !seen.includes(id)
  const module = helpById(id)
  return (
    <>
      <button
        className={fresh ? 'icon-btn help-btn fresh' : 'icon-btn help-btn'}
        aria-label="Справка по разделу"
        onClick={() => {
          setOpen(true)
          if (fresh) void saveGuide({ help_seen: [...seen, id] })
        }}
      >
        <CircleHelp size={20} aria-hidden />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Как пользоваться: ${module.title}`}>
        <div className="help-cards">
          {sheetItems(id).map((item) => (
            <div key={item.q} className="help-card">
              <h3>{item.q}</h3>
              <p>
                <HelpText text={item.a} />
              </p>
            </div>
          ))}
        </div>
        <Link to={`/help/${id}`} className="btn btn-soft btn-block help-all" onClick={() => setOpen(false)}>
          Вся справка: {module.title} <ChevronRight size={18} aria-hidden />
        </Link>
      </Sheet>
    </>
  )
}
