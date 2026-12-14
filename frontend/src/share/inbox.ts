// Присланное через «Поделиться» (public/share-sw.js кладёт во временный кэш на устройстве).
// Здесь — достать самое старое неразобранное и убрать разобранное. Старше суток — стирается.

export const SHARE_CACHE = 'share-inbox'
const MAX_AGE_MS = 24 * 60 * 60 * 1000

export type Shared = { id: string; at: number; title: string; text: string; url: string; files: File[] }
type Meta = Omit<Shared, 'files'> & { files: { n: number; name: string; type: string; size: number }[] }

const hasCaches = () => typeof caches !== 'undefined'

async function metas(cache: Cache): Promise<Meta[]> {
  const keys = await cache.keys()
  const out: Meta[] = []
  for (const req of keys) {
    if (!new URL(req.url).pathname.endsWith('/meta')) continue
    const res = await cache.match(req)
    const m = res ? ((await res.json().catch(() => null)) as Meta | null) : null
    if (m?.id) out.push(m)
  }
  return out.sort((a, b) => a.at - b.at)
}

export async function dropShare(id: string): Promise<void> {
  if (!hasCaches()) return
  const cache = await caches.open(SHARE_CACHE)
  for (const req of await cache.keys()) if (new URL(req.url).pathname.startsWith(`/__share/${id}/`)) await cache.delete(req)
}

/** Самое старое неразобранное (или null). Попутно стирает просроченное. */
export async function nextShare(now = Date.now()): Promise<Shared | null> {
  if (!hasCaches()) return null
  const cache = await caches.open(SHARE_CACHE)
  for (const m of await metas(cache)) {
    if (now - m.at > MAX_AGE_MS) {
      await dropShare(m.id)
      continue
    }
    const files: File[] = []
    for (const f of m.files) {
      const res = await cache.match(`/__share/${m.id}/file/${f.n}`)
      if (res) files.push(new File([await res.blob()], f.name, { type: f.type }))
    }
    return { id: m.id, at: m.at, title: m.title, text: m.text, url: m.url, files }
  }
  return null
}

/** Текст целиком: текст и ссылка (Android часто кладёт ссылку и в text — не повторяем). */
export function sharedBody(s: Pick<Shared, 'text' | 'url'>): string {
  const text = s.text.trim()
  const url = s.url.trim()
  return url && !text.includes(url) ? [text, url].filter(Boolean).join('\n') : text
}

const clamp = (t: string, max = 120) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t)

/**
 * Заголовок и остальное: присланный заголовок, иначе первая строка текста, которая не ссылка
 * (нет такой — сама ссылка); в «остальном» эта строка не повторяется.
 */
export function sharedTask(s: Pick<Shared, 'title' | 'text' | 'url'>): { title: string; note_md: string } {
  const lines = sharedBody(s)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (s.title.trim()) return { title: clamp(s.title.trim()), note_md: lines.join('\n') }
  const found = lines.findIndex((l) => !/^https?:\/\//.test(l))
  const k = found >= 0 ? found : 0
  return { title: clamp(lines[k] ?? '') || 'Без названия', note_md: lines.filter((_, j) => j !== k).join('\n') }
}
