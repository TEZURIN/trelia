// Evernote: файл .enex (экспорт блокнота или заметок). Заметка — <note>: title, created, tag*, source-url,
// content (ENML — XHTML в CDATA), resource* (base64, mime, file-name). Картинка в тексте — <en-media hash>,
// где hash — MD5 содержимого ресурса: по нему ресурс и находим. Текст переводится в Markdown (как наши заметки):
// заголовки, жирный/курсив, ссылки, списки, чек-листы (<en-todo>), таблицы, код, цитаты; ресурсы — вложения
// с ![[имя]] на своём месте. Теги — строкой #тег в конце. Зашифрованные фрагменты (<en-crypt>) не переносятся.
import SparkMD5 from 'spark-md5'

import { cleanName, uniqueName } from '../attachments/names'
import { tagOf } from './todoist'

export type EnexResource = { name: string; mime: string; data: Uint8Array; w?: number; h?: number }
export type ImportNote = { title: string; text: string; resources: EnexResource[]; created?: string }

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/amr': 'amr', 'video/mp4': 'mp4' }

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const md5 = (data: Uint8Array) => SparkMD5.ArrayBuffer.hash(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)

/** 20231215T153000Z → ISO. */
function enDate(s: string | null | undefined): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec((s ?? '').trim())
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : undefined
}

// ---------- ENML → Markdown ----------

const BLOCK = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'pre', 'blockquote', 'hr', 'en-note', 'section', 'article', 'header', 'footer'])

type Ctx = { media: (hash: string) => string | null; used: Set<string> }

/** Мягкий перенос (граница div): подряд идущие сливаются в один перевод строки, абзац (\n\n) остаётся абзацем. */
const SOFT = '\uE000'
function breaks(s: string): string {
  // Пробелы перед переносом — мусор между блоками; после последнего — отступ вложенного списка, не трогаем.
  return s.replace(/(?:[ \t]*[\uE000\n])+/g, (m) => ((m.match(/\n/g)?.length ?? 0) >= 2 ? '\n\n' : '\n'))
}

function inline(nodes: NodeListOf<ChildNode> | ChildNode[], ctx: Ctx): string {
  return Array.from(nodes)
    .map((n) => md(n, ctx))
    .join('')
}

function wrap(mark: string, inner: string): string {
  const t = inner.trim()
  if (!t) return inner
  const lead = inner.match(/^\s*/)![0]
  const tail = inner.match(/\s*$/)![0]
  return `${lead}${mark}${t}${mark}${tail}`
}

function list(el: Element, ctx: Ctx, ordered: boolean): string {
  let n = 0
  const items = Array.from(el.children)
    .filter((c) => c.tagName.toLowerCase() === 'li')
    .map((li) => {
      n++
      const body = breaks(inline(li.childNodes, ctx))
        .replace(/\n{2,}/g, '\n')
        .trim()
      const [first, ...rest] = body.split('\n')
      const todo = /^- \[[ x]\] /.test(first)
      const head = todo ? first : `${ordered ? `${n}.` : '-'} ${first}`
      return [head, ...rest.map((l) => `  ${l}`)].join('\n')
    })
  return `\n\n${items.join('\n')}\n\n`
}

function table(el: Element, ctx: Ctx): string {
  const rows = Array.from(el.getElementsByTagName('tr')).map((tr) =>
    Array.from(tr.children)
      .filter((c) => /^t[dh]$/i.test(c.tagName))
      .map((c) => breaks(inline(c.childNodes, ctx)).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()),
  )
  if (!rows.length) return ''
  const width = Math.max(...rows.map((r) => r.length))
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`
  return `\n\n${[line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n')}\n\n`
}

function md(node: ChildNode, ctx: Ctx): string {
  if (node.nodeType === 3) return (node.textContent ?? '').replace(/\s+/g, ' ')
  if (node.nodeType !== 1) return ''
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  const style = el.getAttribute('style') ?? ''
  switch (tag) {
    case 'br':
      return '\n'
    case 'hr':
      return '\n\n---\n\n'
    // HTML-разборщик не знает, что en-todo и en-media пустые, и кладёт в них следующий текст — выводим и его.
    case 'en-todo':
      return (el.getAttribute('checked') === 'true' ? '- [x] ' : '- [ ] ') + inline(el.childNodes, ctx).trimStart()
    case 'en-media': {
      const hash = (el.getAttribute('hash') ?? '').toLowerCase()
      const name = ctx.media(hash)
      if (name) ctx.used.add(hash)
      return (name ? `\n![[${name}]]\n` : '') + inline(el.childNodes, ctx)
    }
    case 'en-crypt':
      return '\n\n*(Зашифрованный фрагмент Evernote — не перенесён.)*\n\n'
    case 'img': {
      const src = el.getAttribute('src') ?? ''
      return /^https?:\/\//.test(src) ? `![${el.getAttribute('alt') ?? ''}](${src})` : ''
    }
    case 'a': {
      const href = el.getAttribute('href') ?? ''
      const text = inline(el.childNodes, ctx).trim()
      if (!href || href.startsWith('evernote:')) return text
      return !text || text === href ? `<${href}>` : `[${text}](${href})`
    }
    case 'b':
    case 'strong':
      return wrap('**', inline(el.childNodes, ctx))
    case 'i':
    case 'em':
      return wrap('*', inline(el.childNodes, ctx))
    case 's':
    case 'strike':
    case 'del':
      return wrap('~~', inline(el.childNodes, ctx))
    case 'code':
      return wrap('`', inline(el.childNodes, ctx))
    case 'ul':
    case 'ol':
      return list(el, ctx, tag === 'ol')
    case 'table':
      return table(el, ctx)
    case 'pre':
      return `\n\n\`\`\`\n${(el.textContent ?? '').replace(/\n$/, '')}\n\`\`\`\n\n`
    case 'blockquote':
      return `\n\n${breaks(inline(el.childNodes, ctx))
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')}\n\n`
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return `\n\n${'#'.repeat(Number(tag[1]))} ${inline(el.childNodes, ctx).trim()}\n\n`
    case 'script':
    case 'style':
    case 'title':
      return ''
  }
  // Блок кода Evernote — div со стилем -en-codeblock.
  if (/-en-codeblock\s*:\s*true/.test(style)) {
    const lines = Array.from(el.childNodes).map((c) => c.textContent ?? '')
    return `\n\n\`\`\`\n${lines.join('\n').replace(/\n+$/, '')}\n\`\`\`\n\n`
  }
  const inner = inline(el.childNodes, ctx)
  if (tag === 'p') return `\n\n${inner}\n\n`
  // Evernote: строка — <div>, пустая строка — <div><br/></div>.
  if (tag === 'div') return inner.replace(SOFT, '').trim() ? `${SOFT}${inner}${SOFT}` : '\n\n'
  if (BLOCK.has(tag)) return `\n${inner}\n`
  return inner
}

/** Убрать лишние пустые строки и пробелы по краям строк; внутри ``` ничего не трогаем. */
function tidy(text: string): string {
  const out: string[] = []
  let fence = false
  for (const raw of text.split('\n')) {
    if (raw.trim().startsWith('```')) fence = !fence
    if (fence || raw.trim().startsWith('```')) {
      out.push(raw.replace(/\s+$/, ''))
      continue
    }
    const listy = /^\s*([-*]|\d+\.)\s/.test(raw)
    out.push((listy ? raw : raw.trimStart()).replace(/\s+$/, ''))
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function enmlToMarkdown(enml: string, media: (hash: string) => string | null = () => null): { text: string; used: Set<string> } {
  const html = enml.replace(/<\?xml[^>]*\?>/, '').replace(/<!DOCTYPE[^>]*>/i, '')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const root = doc.getElementsByTagName('en-note')[0] ?? doc.body
  const ctx: Ctx = { media, used: new Set() }
  return { text: tidy(breaks(inline(root.childNodes, ctx))), used: ctx.used }
}

// ---------- файл .enex ----------
// Структура ENEX плоская, а содержимое — в CDATA (внутри не бывает «]]>»), поэтому заметки и ресурсы вынимаем
// регулярными выражениями: так быстрее на выгрузках в сотни мегабайт и не зависит от XML-разборщика
// (DOCTYPE и CDATA понимают не все).

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unxml = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e] ?? m),
    )

/** Содержимое всех <tag>…</tag> (без вложенных одноимённых). */
function all(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1])
}
const one = (xml: string, tag: string) => unxml(all(xml, tag)[0] ?? '').trim()

export function parseEnex(xml: string): ImportNote[] {
  if (!/<en-export[\s>]/.test(xml)) throw new Error('Это не файл Evernote (.enex) или он повреждён.')
  return all(xml, 'note').map((note) => {
    const taken: string[] = []
    const byHash = new Map<string, EnexResource>()
    // Ресурсы вырезаем до поиска полей заметки: в них свои <data>, <width> и т. п.
    const resources = all(note, 'resource')
    const head = note.replace(/<resource(?:\s[^>]*)?>[\s\S]*?<\/resource>/g, '')
    for (const r of resources) {
      const raw = all(r, 'data')[0]
      if (raw === undefined) continue
      const data = b64ToBytes(raw)
      const mime = one(r, 'mime') || 'application/octet-stream'
      const given = one(r, 'file-name')
      const hash = md5(data)
      const name = uniqueName(cleanName(given || `${hash.slice(0, 8)}.${EXT[mime] ?? 'bin'}`), taken)
      taken.push(name)
      const w = Number(one(r, 'width')) || undefined
      const h = Number(one(r, 'height')) || undefined
      byHash.set(hash, { name, mime, data, ...(w && h ? { w, h } : {}) })
    }
    const content = (all(head, 'content')[0] ?? '').replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')
    const { text, used } = enmlToMarkdown(content, (h) => byHash.get(h)?.name ?? null)
    const tail: string[] = []
    // Ресурс без <en-media> в тексте — всё равно вложение, ссылка внизу.
    for (const [hash, r] of byHash) if (!used.has(hash)) tail.push(`![[${r.name}]]`)
    const url = one(head, 'source-url')
    if (url) tail.push(`Источник: <${url}>`)
    const tags = all(head, 'tag')
      .map((t) => tagOf(unxml(t)))
      .filter(Boolean)
    if (tags.length) tail.push(tags.map((t) => `#${t}`).join(' '))
    return {
      title: one(head, 'title'),
      text: [text, ...tail].filter(Boolean).join('\n\n'),
      resources: [...byHash.values()],
      created: enDate(one(head, 'created')),
    }
  })
}
