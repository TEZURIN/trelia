// Разбор Markdown заметки: [[ссылки]] (как в Obsidian: [[Название]], [[Название|текст]], [[Название#Заголовок]])
// и #теги. Код (`…` и ```…```) пропускается. Ссылки хранятся в тексте по названию — файл остаётся
// обычным Markdown для Obsidian; при переименовании заметки ссылки на неё переписываются (renameLinks).

/** Убрать код, чтобы [[…]] и #… внутри него не считались. Длина строки сохраняется. */
function stripCode(text: string): string {
  return text.replace(/```[\s\S]*?(```|$)|`[^`\n]*`/g, (m) => m.replace(/[^\n]/g, ' '))
}

// Не ![[…]] — это вложение, а не ссылка на заметку.
const LINK = /(?<!!)\[\[([^\]\n|#]*)(#[^\]\n|]*)?(\|[^\]\n]*)?\]\]/g

export const titleKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

export function extractLinks(text: string): string[] {
  const out = new Map<string, string>()
  for (const m of stripCode(text).matchAll(LINK)) {
    const t = m[1].trim().replace(/\s+/g, ' ')
    if (t && !out.has(titleKey(t))) out.set(titleKey(t), t)
  }
  return [...out.values()]
}

// Тег: # в начале строки или после пробела/скобки, затем буквы/цифры/_/-/вложенность через /.
const TAG = /(^|[\s(,;])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu

export function extractTags(text: string): string[] {
  const out = new Set<string>()
  for (const m of stripCode(text).matchAll(TAG)) out.add(m[2].replace(/[-/]+$/, '').toLowerCase())
  return [...out]
}

export function renameLinks(text: string, from: string, to: string): string {
  const key = titleKey(from)
  return text.replace(LINK, (whole, title: string, heading = '', alias = '') => (titleKey(title) === key ? `[[${to}${heading}${alias}]]` : whole))
}
