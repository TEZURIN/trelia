import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'

import { decodeRgba, parseReceiptQr } from './receipt'

const QR = 't=20261202T1530&s=1234.56&fn=7380440700000001&i=12345&fp=1234567890&n=1'

describe('QR кассового чека', () => {
  it('покупка: сумма в копейках, дата, время, отпечаток', () => {
    expect(parseReceiptQr(QR)).toEqual({ amount: 123456, date: '2026-12-02', time: '15:30', kind: 'expense', key: '7380440700000001:12345:1234567890' })
  })

  it('время с секундами, порядок полей любой, сумма без копеек и с одной цифрой', () => {
    expect(parseReceiptQr('s=150&fn=1&i=2&fp=3&n=1&t=20250101T090807')).toMatchObject({ amount: 15000, date: '2025-01-01', time: '09:08' })
    expect(parseReceiptQr('t=20250101T0908&s=99.5')).toMatchObject({ amount: 9950, key: '' })
  })

  it('возврат покупки и расход кассы — доход, возврат расхода — расход', () => {
    expect(parseReceiptQr(QR.replace('n=1', 'n=2'))?.kind).toBe('income')
    expect(parseReceiptQr(QR.replace('n=1', 'n=3'))?.kind).toBe('income')
    expect(parseReceiptQr(QR.replace('n=1', 'n=4'))?.kind).toBe('expense')
  })

  it('не чек — null', () => {
    expect(parseReceiptQr('https://example.com/?t=1&s=2')).toBeNull()
    expect(parseReceiptQr('WIFI:S:home;T:WPA;P:secret;;')).toBeNull()
    expect(parseReceiptQr('t=20261302T1530&s=10')).toBeNull()
    expect(parseReceiptQr('t=20261202T1530&s=0.00')).toBeNull()
    expect(parseReceiptQr('t=20261202T1530&s=1e5')).toBeNull()
  })

  it('jsQR читает код, нарисованный в пикселях', async () => {
    const qr = QRCode.create(QR, { errorCorrectionLevel: 'M' })
    const n = qr.modules.size
    const scale = 4
    const quiet = 4
    const side = (n + quiet * 2) * scale
    const data = new Uint8ClampedArray(side * side * 4).fill(255)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        if (!qr.modules.get(y, x)) continue
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++) {
            const p = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4
            data[p] = data[p + 1] = data[p + 2] = 0
          }
      }
    expect(await decodeRgba({ data, width: side, height: side })).toBe(QR)
  })
})
