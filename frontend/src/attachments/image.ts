// Подготовка файла перед шифрованием. Большие фото уменьшаются до 2560 px по длинной стороне и
// пережимаются в JPEG: так они быстрее грузятся, меньше занимают места, а метки (GPS, модель телефона)
// при перекодировании пропадают. PNG (скриншоты, прозрачность) и GIF (анимация) остаются как есть.
import type { Prepared } from './model'

export const MAX_SIDE = 2560
const RECODE = /^image\/(jpeg|webp|heic|heif)$/
const QUALITY = 0.85

const read = async (f: Blob) => new Uint8Array(await f.arrayBuffer())

function jpegName(name: string) {
  const dot = name.lastIndexOf('.')
  return `${dot > 0 ? name.slice(0, dot) : name}.jpg`
}

export async function prepareFile(file: File): Promise<Prepared> {
  const mime = file.type || 'application/octet-stream'
  const plain: Prepared = { data: await read(file), mime, name: file.name }
  if (!mime.startsWith('image/') || typeof createImageBitmap !== 'function') return plain
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return plain // браузер не умеет этот формат (HEIC не в Safari) — храним как есть
  }
  const w = bmp.width
  const h = bmp.height
  const big = Math.max(w, h) > MAX_SIDE || file.size > 1.5 * 1024 * 1024 || /hei[cf]/.test(mime)
  if (!RECODE.test(mime) || !big) {
    bmp.close()
    return { ...plain, w, h }
  }
  const k = Math.min(1, MAX_SIDE / Math.max(w, h))
  const cw = Math.round(w * k)
  const ch = Math.round(h * k)
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bmp.close()
    return { ...plain, w, h }
  }
  ctx.drawImage(bmp, 0, 0, cw, ch)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', QUALITY))
  // Пережатое вышло больше исходного (уже сжатый JPEG) — берём исходное, кроме HEIC: его не все покажут.
  if (!blob || (blob.size >= file.size && !/hei[cf]/.test(mime))) return { ...plain, w, h }
  return { data: await read(blob), mime: 'image/jpeg', name: jpegName(file.name), w: cw, h: ch }
}
