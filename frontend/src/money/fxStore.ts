// Снимок курсов на устройстве (meta.fx): обновляется с сервера раз в 6 часов, офлайн — последний.
import { useLiveQuery } from 'dexie-react-hooks'

import { api } from '../api'
import { getMeta, setMeta } from '../db'
import type { FxRates } from './fx'

const META = 'fx'
const REFRESH_MS = 6 * 3600_000

export const loadFx = () => getMeta<FxRates & { fetched?: number }>(META)

export function useFx(): FxRates | null {
  return useLiveQuery(() => loadFx(), []) ?? null
}

/** Обновить снимок, если он старше 6 часов (или force). Без сети — остаёмся со старым. */
export async function refreshFx(force = false): Promise<void> {
  const cur = await loadFx()
  if (!force && cur?.fetched && Date.now() - cur.fetched < REFRESH_MS) return
  try {
    const fx = await api<FxRates>('GET', '/fx/rates')
    await setMeta(META, { ...fx, fetched: Date.now() })
  } catch {
    /* нет сети или курсов ещё нет — попробуем позже */
  }
}
