// Знакомство: три экрана при первом входе нового аккаунта (макет docs/mockups/onboarding.html, вариант 1А).
// Листаются пальцем (нативная прокрутка со щелчком) и кнопкой «Дальше»; «Пропустить» — сразу в приложение.
// Показано — intro_pending: false в общих настройках, на других устройствах не повторится.
// Вернуть — «Справка» → «Показать знакомство ещё раз».
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Banknote, CircleCheck, CloudOff, LockKeyhole, NotebookPen, Sparkles } from 'lucide-react'

import { brand } from '../brand'
import { saveGuide, useGuideSettings } from './settings'

type Slide = { title: string; text: string; art: ReactNode }

const SLIDES: Slide[] = [
  {
    title: 'Пишите как думаете',
    text: `Одна строка для всего: «кофе 250» станет тратой, «завтра в 9 позвонить врачу» — задачей. ${brand.name} поймёт сама, а вы подтвердите одним нажатием.`,
    art: (
      <>
        <span className="intro-chip in-1" style={{ left: '8%', top: '12%' }}>
          <Sparkles size={15} aria-hidden /> кофе 250
        </span>
        <span className="intro-chip in-2 expense" style={{ right: '6%', top: '34%' }}>
          Расход · Кафе · 250 ₽
        </span>
        <span className="intro-chip in-3" style={{ left: '6%', top: '58%' }}>
          <Sparkles size={15} aria-hidden /> завтра в 9 врач
        </span>
        <span className="intro-chip in-4 accent" style={{ right: '8%', top: '80%' }}>
          <CircleCheck size={15} aria-hidden /> Задача · завтра, 9:00
        </span>
      </>
    ),
  },
  {
    title: 'Задачи, заметки и деньги — вместе',
    text: 'Платёж «интернет 600 каждое 5 число» напомнит о себе и сам запишет расход, когда вы его отметите. Заметки ссылаются на задачи, теги собирают всё по одной теме.',
    art: (
      <>
        <span className="intro-chip in-1 accent" style={{ left: '8%', top: '12%' }}>
          <CircleCheck size={15} aria-hidden /> Задачи
        </span>
        <span className="intro-chip in-2 note" style={{ right: '8%', top: '34%' }}>
          <NotebookPen size={15} aria-hidden /> Заметки
        </span>
        <span className="intro-chip in-3 income" style={{ left: '12%', top: '56%' }}>
          <Banknote size={15} aria-hidden /> Деньги
        </span>
        <span className="intro-chip in-4" style={{ right: '6%', top: '80%' }}>
          интернет 600 · 5-го числа
        </span>
      </>
    ),
  },
  {
    title: 'Видите только вы',
    text: 'Всё шифруется на телефоне, ещё до отправки на сервер. Прочитать записи не можем даже мы. Работает и без интернета — отправится, когда появится связь.',
    art: (
      <>
        <span className="intro-lock in-1">
          <LockKeyhole size={44} aria-hidden />
        </span>
        <span className="intro-chip in-3" style={{ left: '50%', top: '80%', translate: '-50% 0' }}>
          <CloudOff size={15} aria-hidden /> и без интернета
        </span>
      </>
    ),
  },
]

/** Новый аккаунт (или «Показать знакомство ещё раз») — поверх приложения, остальное недоступно (inert). */
export function IntroGate() {
  const settings = useGuideSettings()
  return settings?.intro_pending ? createPortal(<Intro />, document.body) : null
}

function Intro() {
  const track = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  const last = at === SLIDES.length - 1

  // Какой экран на виду — по прокрутке (палец или кнопка).
  useEffect(() => {
    const el = track.current
    if (!el) return
    const onScroll = () => setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const go = (i: number) => {
    const el = track.current
    if (!el) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' })
    setAt(i)
  }
  const finish = () => void saveGuide({ intro_pending: false })

  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const self = root.current
    const others = [...document.body.children].filter((el) => el !== self && !el.hasAttribute('inert') && !el.classList.contains('toasts')) as HTMLElement[]
    for (const el of others) el.inert = true
    return () => {
      for (const el of others) el.inert = false
    }
  }, [])

  return (
    <div
      ref={root}
      className="intro"
      role="dialog"
      aria-modal="true"
      aria-label={`Знакомство с ${brand.name}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' && !last) go(at + 1)
        if (e.key === 'ArrowLeft' && at > 0) go(at - 1)
      }}
    >
      <div className="intro-top">
        <span className="intro-brand">{brand.name}</span>
        <button className="link-btn" onClick={finish}>
          Пропустить
        </button>
      </div>
      <div className="intro-track" ref={track}>
        {SLIDES.map((s, i) => (
          <section key={s.title} className={i === at ? 'intro-slide on' : 'intro-slide'} aria-hidden={i !== at} aria-roledescription="слайд" aria-label={`${i + 1} из ${SLIDES.length}`}>
            <div className="intro-art" aria-hidden>
              {s.art}
            </div>
            <h2>{s.title}</h2>
            <p>{s.text}</p>
          </section>
        ))}
      </div>
      <div className="intro-foot">
        <div className="intro-dots" role="tablist" aria-label="Экраны знакомства">
          {SLIDES.map((s, i) => (
            <button key={s.title} role="tab" aria-selected={i === at} aria-label={`${i + 1}: ${s.title}`} onClick={() => go(i)} />
          ))}
        </div>
        <button className="btn btn-primary btn-block" autoFocus onClick={() => (last ? finish() : go(at + 1))}>
          {last ? 'Начать' : 'Дальше'}
        </button>
      </div>
    </div>
  )
}
