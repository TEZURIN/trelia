// ZIP без сжатия (метод STORE) — для экспорта: внешних зависимостей нет, архив открывает любой архиватор.
// Имена — UTF-8 (флаг 0x0800), время — местное в формате DOS. Без ZIP64: архив до 4 ГБ (квота вложений — 1 ГБ).
export type ZipEntry = { name: string; data: Uint8Array | string }

const TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function dosTime(d: Date): [number, number] {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return [time, date]
}

export function zip(entries: ZipEntry[], when = new Date()): Uint8Array {
  const enc = new TextEncoder()
  const [time, date] = dosTime(when)
  const files = entries.map((e) => ({ name: enc.encode(e.name), data: typeof e.data === 'string' ? enc.encode(e.data) : e.data }))
  const local = files.reduce((n, f) => n + 30 + f.name.length + f.data.length, 0)
  const central = files.reduce((n, f) => n + 46 + f.name.length, 0)
  const out = new Uint8Array(local + central + 22)
  const v = new DataView(out.buffer)
  let p = 0
  const offsets: number[] = []
  const crcs: number[] = []
  for (const f of files) {
    const crc = crc32(f.data)
    crcs.push(crc)
    offsets.push(p)
    v.setUint32(p, 0x04034b50, true)
    v.setUint16(p + 4, 20, true) // версия для распаковки
    v.setUint16(p + 6, 0x0800, true) // имена в UTF-8
    v.setUint16(p + 8, 0, true) // STORE
    v.setUint16(p + 10, time, true)
    v.setUint16(p + 12, date, true)
    v.setUint32(p + 14, crc, true)
    v.setUint32(p + 18, f.data.length, true)
    v.setUint32(p + 22, f.data.length, true)
    v.setUint16(p + 26, f.name.length, true)
    v.setUint16(p + 28, 0, true)
    out.set(f.name, p + 30)
    out.set(f.data, p + 30 + f.name.length)
    p += 30 + f.name.length + f.data.length
  }
  const cd = p
  files.forEach((f, i) => {
    v.setUint32(p, 0x02014b50, true)
    v.setUint16(p + 4, 20, true)
    v.setUint16(p + 6, 20, true)
    v.setUint16(p + 8, 0x0800, true)
    v.setUint16(p + 10, 0, true)
    v.setUint16(p + 12, time, true)
    v.setUint16(p + 14, date, true)
    v.setUint32(p + 16, crcs[i], true)
    v.setUint32(p + 20, f.data.length, true)
    v.setUint32(p + 24, f.data.length, true)
    v.setUint16(p + 28, f.name.length, true)
    // дополнительное поле, комментарий, диск, атрибуты — нули
    v.setUint32(p + 42, offsets[i], true)
    out.set(f.name, p + 46)
    p += 46 + f.name.length
  })
  v.setUint32(p, 0x06054b50, true)
  v.setUint16(p + 8, files.length, true)
  v.setUint16(p + 10, files.length, true)
  v.setUint32(p + 12, p - cd, true)
  v.setUint32(p + 16, cd, true)
  return out
}
