// Ссылка blob: на расшифрованное вложение — для <img> и скачивания. Ссылки живут, пока открыто
// приложение (их немного, а пересоздавать при каждом показе — мигание картинок).
import { useEffect, useState } from 'react'

import { ApiError } from '../api'
import { useSyncState } from '../store'
import { isImage } from './model'
import { NotUploadedYet, loadFile } from './transfer'

const urls = new Map<string, string>()

/** Картинки — со своим типом (для <img>); остальное — как поток байтов: такой blob: браузер не
 *  станет открывать как страницу (HTML или SVG из вложения не выполнится в нашем адресе). */
export async function fileUrl(att: { id: string; key: string; mime: string }): Promise<string> {
  const cached = urls.get(att.id)
  if (cached) return cached
  const data = await loadFile(att)
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: isImage(att.mime) ? att.mime : 'application/octet-stream' }))
  urls.set(att.id, url)
  return url
}

export type FileStatus = 'loading' | 'ready' | 'pending' | 'offline' | 'error'
export const statusOf = (e: unknown): FileStatus => (e instanceof NotUploadedYet ? 'pending' : e instanceof ApiError && e.offline ? 'offline' : 'error')

export function useFileUrl(att: { id: string; key: string; mime: string } | undefined): { url?: string; status: FileStatus } {
  const [state, setState] = useState<{ id?: string; url?: string; status: FileStatus }>({ status: 'loading' })
  // Не загрузилось (ещё не на сервере, нет связи) — пробуем снова после каждой синхронизации.
  const { lastOk } = useSyncState()
  const retry = state.status === 'ready' ? 0 : lastOk
  useEffect(() => {
    if (!att) return
    let alive = true
    fileUrl(att)
      .then((url) => alive && setState({ id: att.id, url, status: 'ready' }))
      .catch((e) => alive && setState({ id: att.id, status: statusOf(e) }))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- вложение не меняется под тем же id
  }, [att?.id, retry])
  return state.id === att?.id ? state : { status: 'loading' }
}

/** Сохранить вложение на устройство (скачать). */
export async function downloadFile(att: { id: string; key: string; mime: string; name: string }): Promise<void> {
  const a = document.createElement('a')
  a.href = await fileUrl(att)
  a.download = att.name
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
}
