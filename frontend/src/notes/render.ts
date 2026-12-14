// Просмотр заметки: Markdown → HTML (marked, GFM: чек-листы, таблицы) + [[ссылки]] и #теги,
// затем DOMPurify — HTML из заметки не может выполнить скрипт (данные могли прийти с другого устройства).
import DOMPurify from 'dompurify'
import { Marked, type TokenizerAndRendererExtension } from 'marked'

import { titleKey } from './links'

export type LinkTarget = { kind: 'note' | 'task' | 'project' | 'account' | 'category'; id: string; title: string }
export type Resolve = (title: string) => LinkTarget | undefined
/** Вложение для ![[имя]]: картинка встраивается, файл — ссылкой-плашкой. */
export type EmbedInfo = { id: string; name: string; image: boolean; size: string; w?: number; h?: number }
export type ResolveEmbed = (name: string) => EmbedInfo | undefined

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const KIND_LABEL: Record<LinkTarget['kind'], string> = { note: 'заметка', task: 'задача', project: 'проект', account: 'счёт', category: 'категория' }
const HREF: Record<LinkTarget['kind'], (id: string) => string> = {
  note: (id) => `/notes/${id}`,
  task: () => '/tasks',
  project: () => '/tasks',
  account: () => '/money',
  category: () => '/money',
}

function makeMarked(resolve: Resolve, resolveEmbed: ResolveEmbed) {
  // ![[имя]] — вложение (как в Obsidian). Картинка без src: байты расшифровываются на устройстве и
  // подставляются после показа (NotePage), пока — место нужного размера, чтобы текст не прыгал.
  const embed: TokenizerAndRendererExtension = {
    name: 'embed',
    level: 'inline',
    start: (src) => src.indexOf('![['),
    tokenizer(src) {
      const m = /^!\[\[([^\]\n|#]+)(?:\|[^\]\n]*)?\]\]/.exec(src)
      if (m && m[1].trim()) return { type: 'embed', raw: m[0], name: m[1].trim() }
      return undefined
    },
    renderer(t) {
      const name = t.name as string
      const e = resolveEmbed(name)
      if (!e) return `<span class="att-missing">${esc(name)} — вложения нет</span>`
      if (e.image) {
        const size = e.w && e.h ? ` width="${e.w}" height="${e.h}"` : ''
        return `<span class="att-embed"><img class="att-img" data-att="${esc(e.id)}" alt="${esc(e.name)}"${size}></span>`
      }
      return `<a class="att-file" href="#" data-att="${esc(e.id)}">${esc(e.name)} <span class="att-size">${esc(e.size)}</span></a>`
    },
  }
  const wikilink: TokenizerAndRendererExtension = {
    name: 'wikilink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenizer(src) {
      const m = /^\[\[([^\]\n|#]*)(#[^\]\n|]*)?(\|([^\]\n]*))?\]\]/.exec(src)
      if (m && m[1].trim()) return { type: 'wikilink', raw: m[0], title: m[1].trim(), alias: m[4]?.trim() }
      return undefined
    },
    renderer(t) {
      const title = t.title as string
      const text = esc((t.alias as string | undefined) || title)
      const target = resolve(title)
      if (!target) return `<a class="wikilink missing" href="#" data-create="${esc(title)}" title="Такой заметки нет — создать">${text}</a>`
      return `<a class="wikilink wikilink-${target.kind}" href="${HREF[target.kind](target.id)}" data-internal title="${KIND_LABEL[target.kind]}">${text}</a>`
    },
  }
  const tag: TokenizerAndRendererExtension = {
    name: 'tag',
    level: 'inline',
    start(src) {
      const m = /(^|[\s(,;])#[\p{L}\p{N}_]/u.exec(src)
      return m ? m.index + m[1].length : undefined
    },
    tokenizer(src) {
      const m = /^#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/u.exec(src)
      if (m) return { type: 'tag', raw: m[0], tag: m[1].replace(/[-/]+$/, '') }
      return undefined
    },
    renderer: (t) => `<a class="tag" href="/tags/${encodeURIComponent((t.tag as string).toLowerCase())}" data-internal>#${esc(t.tag as string)}</a>`,
  }
  const marked = new Marked({ gfm: true, breaks: true, extensions: [embed, wikilink, tag] })
  // Галочки нажимаются: номер пункта по порядку — по нему просмотр переключает строку в тексте (toggleItem ниже).
  let box = 0
  marked.use({
    renderer: {
      checkbox: ({ checked }) => `<input type="checkbox" data-check="${box++}"${checked ? ' checked' : ''}> `,
      // Открытый пункт чек-листа — с кнопкой «Сделать задачей» (если он ещё не ссылается на задачу).
      listitem(item) {
        let html = this.parser.parse(item.tokens)
        const first = item.text.split('\n')[0].trim()
        // Имя галочки для экранного диктора — текст пункта (QA 2026-12-05, №11). Своя галочка — первая без имени
        // (вложенные пункты уже разобраны и подписаны).
        if (item.task) {
          const label = first.replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, a, b) => b ?? a).replace(/[*_~`]/g, '').trim() || 'Пункт'
          html = html.replace(/<input type="checkbox"(?! aria-label)/, `<input type="checkbox" aria-label="${esc(label)}"`)
        }
        const linked = [...first.matchAll(/\[\[([^\]|#]+)/g)].some((m) => resolve(m[1].trim())?.kind === 'task')
        if (!item.task || item.checked || !first || linked) return `<li>${html}</li>\n`
        const btn = `<button type="button" class="to-task" data-totask="${esc(first)}" title="Сделать задачей">→ задача</button>`
        const nested = html.search(/<(ul|ol)[\s>]/)
        return `<li>${nested < 0 ? html + btn : html.slice(0, nested) + btn + html.slice(nested)}</li>\n`
      },
    },
  })
  return marked
}

export function renderMarkdown(text: string, resolve: Resolve, resolveEmbed: ResolveEmbed = () => undefined): string {
  const html = makeMarked(resolve, resolveEmbed).parse(text, { async: false }) as string
  const clean = DOMPurify.sanitize(html, { ADD_ATTR: ['data-internal', 'data-create', 'data-att', 'target'] })
  // Внешние ссылки — в новой вкладке и без передачи адреса.
  return clean.replace(/<a href="(https?:[^"]*)"/g, '<a href="$1" target="_blank" rel="noopener noreferrer"')
}

/** Поиск цели ссылки по названию среди заметок, задач, проектов, счетов, категорий. */
export function makeResolver(targets: LinkTarget[]): Resolve {
  const byKey = new Map<string, LinkTarget>()
  // Заметки важнее: при совпадении названий ссылка ведёт на заметку.
  for (const t of [...targets].sort((a, b) => (a.kind === 'note' ? 1 : 0) - (b.kind === 'note' ? 1 : 0))) if (t.title.trim()) byKey.set(titleKey(t.title), t)
  return (title) => byKey.get(titleKey(title))
}

type Tok = { type: string; raw: string; task?: boolean; items?: Tok[]; tokens?: Tok[] }

/**
 * Где в тексте стоят галочки, которые рисует просмотр: позиции «[» по порядку. Считает тот же лексер marked,
 * что и просмотр, — пустой пункт «- [ ]», «- [x]текст», код с отступом, HTML-комментарий не сбивают номера
 * (QA 2026-12-05, №4). Поиск — только внутри куска текста, из которого вырос токен.
 */
export function taskBoxes(text: string): number[] {
  const out: number[] = []
  const tokens = new Marked({ gfm: true, breaks: true }).lexer(text) as unknown as Tok[]
  const cur = { at: 0 }
  const visit = (toks: Tok[], end: number) => {
    for (const t of toks) {
      if (t.type === 'list') {
        for (const item of t.items ?? []) {
          const first = item.raw.split('\n')[0].trimStart()
          const at = text.indexOf(first, cur.at)
          if (item.task) {
            const box = at >= 0 && at < end ? text.indexOf('[', at) : -1
            out.push(box >= 0 && /^\[[ xX]\]/.test(text.slice(box, box + 3)) ? box : -1)
          }
          if (at >= 0 && at < end) cur.at = at + first.length
          visit(item.tokens ?? [], end)
        }
      } else if (t.type === 'blockquote') visit(t.tokens ?? [], end)
    }
  }
  let pos = 0
  for (const t of tokens) {
    cur.at = Math.max(cur.at, pos)
    visit([t], pos + t.raw.length)
    pos += t.raw.length
  }
  return out
}

/** Переключить n-ю галочку просмотра в тексте. null — такой нет. */
export function toggleItem(text: string, n: number): string | null {
  const at = taskBoxes(text)[n]
  if (at === undefined || at < 0) return null
  return text.slice(0, at + 1) + (text[at + 1] === ' ' ? 'x' : ' ') + text.slice(at + 2)
}
