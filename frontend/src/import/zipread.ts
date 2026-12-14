// Чтение ZIP (резервная копия Todoist): центральный каталог, методы STORE и DEFLATE. DEFLATE распаковывает
// встроенный в браузер DecompressionStream('deflate-raw') — без библиотек. Папки и служебные файлы macOS
// (__MACOSX/, .DS_Store) пропускаются.

export type ZipFile = { name: string; data: Uint8Array }

/** Сколько всего можно распаковать: резервная копия Todoist — мегабайты; «ZIP-бомба» (килобайты, которые
 *  раздуваются в гигабайты) иначе повесила бы вкладку (QA 2026-12-05, №16). */
export const MAX_UNZIPPED = 200 * 1024 * 1024
const TOO_BIG = 'Архив слишком большой после распаковки — это не резервная копия Todoist?'

/** Распаковать, но не больше `left` байт: поток читается кусками и обрывается на пределе. */
async function inflate(data: Uint8Array, left: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > left) {
      await reader.cancel()
      throw new Error(TOO_BIG)
    }
    parts.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

export const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04

export async function unzip(bytes: Uint8Array, limit = MAX_UNZIPPED): Promise<ZipFile[]> {
  let left = limit
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // Конец центрального каталога: сигнатура 0x06054b50 в последних 64 КБ + 22 байта.
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Это не ZIP-архив или он повреждён.')
  const count = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const utf8 = new TextDecoder()
  const out: ZipFile[] = []
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP-архив повреждён.')
    const method = v.getUint16(p + 10, true)
    const size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true)
    const extraLen = v.getUint16(p + 30, true)
    const commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || name.split('/').pop()!.startsWith('.')) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = bytes.subarray(start, start + size)
    let data: Uint8Array
    if (method === 0) data = raw.slice()
    else if (method === 8) data = await inflate(raw, left)
    else throw new Error(`Файл «${name}» сжат неизвестным способом (${method}).`)
    if (data.length > left) throw new Error(TOO_BIG)
    left -= data.length
    out.push({ name, data })
  }
  return out
}
