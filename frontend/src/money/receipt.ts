// Кассовый чек по QR-коду (54-ФЗ): в коде строка вида
//   t=20261202T1530&s=1234.56&fn=7380440700000000&i=12345&fp=1234567890&n=1
// t — дата и время, s — сумма в рублях, fn/i/fp — номер фискального накопителя, документа и его
// признак (вместе — отпечаток чека), n — вид: 1 приход (покупка), 2 возврат прихода, 3 расход,
// 4 возврат расхода. Всё разбирается на устройстве: в ФНС и куда-либо ещё ничего не уходит.

export type Receipt = {
  /** Сумма в копейках. */
  amount: number
  /** YYYY-MM-DD */
  date: string
  /** HH:MM или '' */
  time: string
  /** Покупка и возврат расхода — расход; возврат покупки и расход кассы (скупка) — доход. */
  kind: 'expense' | 'income'
  /** fn:i:fp — по нему узнаём уже записанный чек; '' если в коде их нет. */
  key: string
}

export function parseReceiptQr(text: string): Receipt | null {
  const raw = text.trim()
  if (!/(^|&)t=/.test(raw) || !/(^|&)s=/.test(raw)) return null
  const p = new URLSearchParams(raw)
  const t = p.get('t') ?? ''
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(t) ?? /^(\d{4})(\d{2})(\d{2})/.exec(t)
  if (!m) return null
  const [, y, mo, d, hh, mm] = m
  const date = `${y}-${mo}-${d}`
  if (Number.isNaN(new Date(`${date}T12:00:00`).getTime()) || +mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null
  const s = (p.get('s') ?? '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [rub, kop = ''] = s.split('.')
  const amount = Number(rub) * 100 + Number(kop.padEnd(2, '0'))
  if (!amount) return null
  const n = p.get('n')
  const fn = p.get('fn') ?? ''
  const i = p.get('i') ?? ''
  const fp = p.get('fp') ?? ''
  return {
    amount,
    date,
    time: hh && mm ? `${hh}:${mm}` : '',
    kind: n === '2' || n === '3' ? 'income' : 'expense',
    key: fn && i && fp ? `${fn}:${i}:${fp}` : '',
  }
}

type Rgba = { data: Uint8ClampedArray; width: number; height: number }

/** QR в пикселях (jsQR). Отдельно от картинки — проверяется в тестах без canvas. */
export async function decodeRgba(img: Rgba): Promise<string | null> {
  const { default: jsQR } = await import('jsqr')
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null
}

type Detector = { detect: (src: ImageBitmap) => Promise<{ rawValue: string }[]> }
type DetectorCtor = new (o: { formats: string[] }) => Detector

/**
 * Найти QR чека на фото. Сначала BarcodeDetector (встроен в Chrome на Android — быстрый и находит
 * код даже под углом), иначе jsQR на нескольких масштабах: мелкий код на большом фото лучше ищется
 * крупно, крупный — в уменьшенном. Предпочитаем код, который разбирается как чек.
 */
export async function findReceiptQr(file: Blob): Promise<string | null> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return null // формат не открывается (HEIC вне Safari)
  }
  try {
    const BD = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector
    if (BD) {
      try {
        const found = (await new BD({ formats: ['qr_code'] }).detect(bmp)).map((r) => r.rawValue)
        const best = found.find((v) => parseReceiptQr(v)) ?? found[0]
        if (best) return best
      } catch {
        // формат не поддержан — ниже jsQR
      }
    }
    let first: string | null = null
    for (const side of [1400, 2200, 900]) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
      const w = Math.round(bmp.width * k)
      const h = Math.round(bmp.height * k)
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return null
      ctx.drawImage(bmp, 0, 0, w, h)
      const text = await decodeRgba(ctx.getImageData(0, 0, w, h))
      if (text && parseReceiptQr(text)) return text
      first ??= text
      if (k === 1 && side >= Math.max(bmp.width, bmp.height)) break // крупнее не будет
    }
    return first
  } finally {
    bmp.close()
  }
}
