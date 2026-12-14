// Название устройства из User-Agent — как его узнает человек: «iPhone · Safari», «Mac · Chrome».
import { describe, expect, it } from 'vitest'

import { describeDevice, seenLabel } from './device'

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidTab: 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  yandex: 'Mozilla/5.0 (Linux; Android 12; M2101K6G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 YaBrowser/24.4.1.99.00 SA/3 Mobile Safari/537.36',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
}

describe('describeDevice', () => {
  it.each([
    ['iphone', 'iPhone', 'Safari', 'phone'],
    ['iphoneChrome', 'iPhone', 'Chrome', 'phone'],
    ['ipad', 'iPad', 'Safari', 'tablet'],
    ['macChrome', 'Mac', 'Chrome', 'computer'],
    ['macSafari', 'Mac', 'Safari', 'computer'],
    ['winEdge', 'Windows', 'Edge', 'computer'],
    ['android', 'Android', 'Chrome', 'phone'],
    ['androidTab', 'Android-планшет', 'Chrome', 'tablet'],
    ['yandex', 'Android', 'Яндекс Браузер', 'phone'],
    ['linuxFirefox', 'Linux', 'Firefox', 'computer'],
  ] as const)('%s', (key, name, browser, kind) => {
    expect(describeDevice(UA[key])).toEqual({ name, browser, kind })
  })

  it('без User-Agent — «Неизвестное устройство»', () => {
    expect(describeDevice(null)).toEqual({ name: 'Неизвестное устройство', browser: '', kind: 'computer' })
  })
})

describe('seenLabel', () => {
  const now = new Date('2026-12-02T15:00:00').getTime()
  it.each([
    ['2026-12-02T14:59:30', 'в последний час'],
    ['2026-12-02T14:20:00', 'в последний час'],
    ['2026-12-02T09:05:00', 'сегодня в 09:05'],
    ['2026-12-01T22:10:00', 'вчера в 22:10'],
    ['2026-11-20T10:00:00', '20 нояб.'],
    ['2025-11-20T10:00:00', '20 нояб. 2025 г.'],
  ])('%s → %s', (at, label) => {
    expect(seenLabel(new Date(at).toISOString(), now)).toBe(label)
  })
})
