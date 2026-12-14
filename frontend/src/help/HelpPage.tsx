// «Справка» (профиль → «Справка», /help): поиск по всем вопросам и плитки модулей; /help/<модуль> — все
// вопросы модуля, раскрываются по нажатию. Текст — help/content.ts, тот же, что в листе «?».
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Banknote, CircleCheck, Database, NotebookPen, Search, ShieldCheck, Sparkles, Sun, Users } from 'lucide-react'

import { brand } from '../brand'
import { toast } from '../toast'
import { saveGuide, useGuideSettings } from '../onboarding/settings'
import { HELP, type HelpId, type HelpItem, searchHelp } from './content'
import { HelpText } from './HelpButton'

const ICON: Record<HelpId, typeof Sun> = {
  quick: Sparkles, today: Sun, tasks: CircleCheck, notes: NotebookPen, money: Banknote, groups: Users, security: ShieldCheck, data: Database,
}

function Question({ item, open, sub }: { item: HelpItem; open?: boolean; sub?: string }) {
  return (
    <details className="help-q" open={open}>
      <summary>
        <span className="grow">
          {item.q}
          {sub && <span className="sub"> · {sub}</span>}
        </span>
      </summary>
      <p>
        <HelpText text={item.a} />
      </p>
    </details>
  )
}

export function HelpPage() {
  const { module: id } = useParams()
  const module = HELP.find((m) => m.id === id)
  const [q, setQ] = useState('')
  const settings = useGuideSettings()
  const found = q.trim() ? searchHelp(q) : null

  if (module) {
    return (
      <div className="page">
        <header className="page-head">
          <Link to="/help" className="icon-btn" aria-label="Назад к справке">
            <ArrowLeft size={20} />
          </Link>
          <div className="grow">
            <h1>{module.title}</h1>
            <div className="page-sub">{module.sub}</div>
          </div>
        </header>
        <div className="card help-list">
          {module.items.map((item) => (
            <Question key={item.q} item={item} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <header className="page-head">
        <Link to="/settings" className="icon-btn" aria-label="Назад">
          <ArrowLeft size={20} />
        </Link>
        <div className="grow">
          <h1>Справка</h1>
          <div className="page-sub">Как пользоваться {brand.name}</div>
        </div>
      </header>
      <label className="search-field">
        <Search size={18} aria-hidden />
        <input type="search" aria-label="Поиск по справке" placeholder="Например: удалить, чек, семья" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
      </label>

      {found ? (
        found.length ? (
          <div className="card help-list">
            {found.slice(0, 12).map(({ module: m, item }) => (
              <Question key={m.id + item.q} item={item} sub={m.title} open={found.length === 1} />
            ))}
          </div>
        ) : (
          <div className="empty card">
            <h2>Ничего не нашлось</h2>
            <p>Попробуйте другое слово или откройте раздел ниже.</p>
          </div>
        )
      ) : (
        <div className="help-mods">
          {HELP.map((m) => {
            const Icon = ICON[m.id]
            return (
              <Link key={m.id} to={`/help/${m.id}`} className="help-mod">
                <span className="help-mod-ico">
                  <Icon size={20} aria-hidden />
                </span>
                <b>{m.title}</b>
                <span className="sub">{m.sub}</span>
              </Link>
            )
          })}
        </div>
      )}

      <h3 className="sec-title">Знакомство</h3>
      <div className="card">
        <button
          className="row"
          onClick={() => {
            void saveGuide({ intro_pending: true })
          }}
        >
          <Sparkles size={20} className="row-icon" aria-hidden />
          <div className="grow">
            <div>Показать знакомство ещё раз</div>
            <div className="sub">Три экрана о том, что умеет {brand.name}</div>
          </div>
        </button>
        {settings?.first_steps && (
          <button
            className="row"
            onClick={() => {
              void saveGuide({ first_steps: null })
              toast('«Первые шаги» снова на экране «Сегодня»')
            }}
          >
            <CircleCheck size={20} className="row-icon" aria-hidden />
            <div className="grow">
              <div>Вернуть «Первые шаги»</div>
              <div className="sub">Карточка с подсказками на «Сегодня»</div>
            </div>
          </button>
        )}
      </div>
      <p className="muted small card-note">
        Не нашли ответ? Напишите нам: <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
      </p>
    </div>
  )
}
