// «Сделать задачей» из пункта чек-листа: дату, приоритет и теги разбирает тот же разбор, что и быстрый ввод.
import { parseQuick } from '../quick/parse'
import { titleKey } from './links'
import type { Priority } from '../tasks/lists'
import type { Recurrence } from '../tasks/recur'

export type ItemTask = { title: string; tags: string[]; priority: Priority; due_date?: string; due_time?: string; recurrence?: Recurrence }

/** Markdown пункта → обычный текст: [[A|b]] → b, **x** → x, `x` → x. */
const plain = (s: string) =>
  s
    .replace(/\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_, a, b) => (b ?? a).trim())
    .replace(/(\*\*|__|\*|_|~~|`)(.+?)\1/g, '$2')
    .trim()

export function itemToTask(item: string, ctx: { today: string }): ItemTask {
  const text = plain(item)
  const p = parseQuick(text, { today: ctx.today, mainCurrency: 'RUB', categories: [], projects: [], hints: [], now: 0 })
  // Число в пункте («3 мешка») — часть названия, а не сумма: убираем из разбора только теги, даты и приоритет.
  let title = p.title
  if (p.amount) {
    const noAmount = parseQuick(text.replace(/(\d)/g, '⁣$1'), { today: ctx.today, mainCurrency: 'RUB', categories: [], projects: [], hints: [], now: 0 })
    title = noAmount.title.replace(/⁣/g, '')
  }
  const out: ItemTask = { title, tags: p.tags, priority: p.priority }
  if (p.due_date) out.due_date = p.due_date
  if (p.due_time) out.due_time = p.due_time
  if (p.recurrence) out.recurrence = p.recurrence
  return out
}

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Заменить текст открытого пункта на [[ссылку]] на задачу (теги остаются в заметке). null — пункт не найден. */
export function linkItem(text: string, item: string, title: string, tags: string[]): string | null {
  const re = new RegExp(`^([ \\t]*[-*+][ \\t]+\\[ \\][ \\t]+)${escRe(item.trim())}[ \\t]*$`, 'm')
  if (!re.test(text)) return null
  const tail = tags.map((t) => ` #${t}`).join('')
  return text.replace(re, (_, lead: string) => `${lead}[[${title}]]${tail}`)
}

/** Куски текста, которые просмотр не рисует пунктами: код в ``` / ~~~ и HTML-комментарии. Пример «- [x] [[Задача]]»
 *  в коде не должен выполнять настоящую задачу (QA 2026-12-05, №4). */
function hidden(text: string): (at: number) => boolean {
  const spans: [number, number][] = []
  for (const m of text.matchAll(/^[ \t]*(```|~~~)[^\n]*\n[\s\S]*?(?:^[ \t]*\1[^\n]*$|(?![\s\S]))/gm)) spans.push([m.index, m.index + m[0].length])
  for (const m of text.matchAll(/<!--[\s\S]*?(?:-->|$(?![\s\S]))/g)) spans.push([m.index, m.index + m[0].length])
  return (at) => spans.some(([a, b]) => at >= a && at < b)
}

// Пункт чек-листа, который начинается со [[ссылки]]: «- [ ] [[Название]] …».
const LINKED_ITEM = /^([ \t]*[-*+][ \t]+\[)([ xX])(\][ \t]+\[\[([^\]\n|#]*)(?:#[^\]\n|]*)?(?:\|[^\]\n]*)?\]\])/gm

/**
 * Отметить (или снять) пункты, которые ссылаются на задачу `title`: задача из чек-листа выполнена — галочка
 * в заметке. null — менять нечего.
 */
export function setItemDone(text: string, title: string, done: boolean): string | null {
  const key = titleKey(title)
  let changed = false
  const inCode = hidden(text)
  const out = text.replace(LINKED_ITEM, (m, lead: string, mark: string, rest: string, name: string, at: number) => {
    if (titleKey(name) !== key || (mark !== ' ') === done || inCode(at)) return m
    changed = true
    return `${lead}${done ? 'x' : ' '}${rest}`
  })
  return changed ? out : null
}


/** Отмечена ли задача в тексте: по названию — есть ли хоть один отмеченный пункт со ссылкой на неё. */
function linkedState(text: string): Map<string, { title: string; done: boolean }> {
  const out = new Map<string, { title: string; done: boolean }>()
  const inCode = hidden(text)
  for (const m of text.matchAll(LINKED_ITEM)) {
    const title = m[4].trim()
    if (!title || inCode(m.index)) continue
    const k = titleKey(title)
    const cur = out.get(k)
    out.set(k, { title: cur?.title ?? title, done: (cur?.done ?? false) || m[2] !== ' ' })
  }
  return out
}

/**
 * Галочку у пункта-задачи («- [ ] [[Задача]]») поставили или сняли в заметке — какие задачи выполнить или вернуть.
 * Новые пункты не считаются: их только что вписали, а не отметили.
 */
export function checkChanges(before: string, after: string): { title: string; done: boolean }[] {
  const was = linkedState(before)
  const out: { title: string; done: boolean }[] = []
  for (const [k, now] of linkedState(after)) {
    const prev = was.get(k)
    if (prev && prev.done !== now.done) out.push({ title: now.title, done: now.done })
  }
  return out
}
