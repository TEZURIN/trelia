// Имена вложений: без символов, ломающих ![[…]], и уникальные в пределах заметки. Отдельно от model.ts —
// без базы данных, чтобы разбор импорта (import/enex.ts) оставался чистой функцией.

/** Имя без символов, ломающих ![[…]], и без путей. */
export function cleanName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[[\]|#^\n\r\t]/g, '_').replace(/\s+/g, ' ').trim()
  return clean || 'файл'
}

/** «фото.jpg», занято → «фото (2).jpg». Сравнение без учёта регистра. */
export function uniqueName(name: string, taken: string[]): string {
  const busy = new Set(taken.map((t) => t.toLowerCase()))
  if (!busy.has(name.toLowerCase())) return name
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let i = 2; ; i++) {
    const next = `${stem} (${i})${ext}`
    if (!busy.has(next.toLowerCase())) return next
  }
}
