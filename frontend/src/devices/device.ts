// Устройство из User-Agent: название, браузер и вид (для значка). Только самое узнаваемое —
// «iPhone · Safari», «Mac · Chrome»: модели и версии людям в списке устройств не нужны.
export type DeviceKind = 'phone' | 'tablet' | 'computer'
export type Device = { name: string; browser: string; kind: DeviceKind }

function browserOf(ua: string): string {
  if (/YaBrowser|YaSearchBrowser/.test(ua)) return 'Яндекс Браузер'
  if (/Edg(A|iOS)?\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet'
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox'
  if (/Chrome|CriOS/.test(ua)) return 'Chrome'
  if (/Safari/.test(ua)) return 'Safari'
  return ''
}

export function describeDevice(ua: string | null | undefined): Device {
  if (!ua) return { name: 'Неизвестное устройство', browser: '', kind: 'computer' }
  const browser = browserOf(ua)
  if (/iPhone|iPod/.test(ua)) return { name: 'iPhone', browser, kind: 'phone' }
  if (/iPad/.test(ua)) return { name: 'iPad', browser, kind: 'tablet' }
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? { name: 'Android', browser, kind: 'phone' } : { name: 'Android-планшет', browser, kind: 'tablet' }
  if (/Macintosh|Mac OS X/.test(ua)) return { name: 'Mac', browser, kind: 'computer' }
  if (/Windows/.test(ua)) return { name: 'Windows', browser, kind: 'computer' }
  if (/CrOS/.test(ua)) return { name: 'Chromebook', browser, kind: 'computer' }
  if (/Linux/.test(ua)) return { name: 'Linux', browser, kind: 'computer' }
  return { name: 'Неизвестное устройство', browser, kind: 'computer' }
}

/** Когда устройство было в сети. Сервер отмечает это не чаще раза в час — точнее часа не говорим. */
export function seenLabel(iso: string, now = Date.now()): string {
  const at = new Date(iso)
  if (now - at.getTime() < 60 * 60_000) return 'в последний час'
  const time = at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const today = day(new Date(now))
  if (day(at) === today) return `сегодня в ${time}`
  if (day(at) === day(new Date(today - 43_200_000))) return `вчера в ${time}`
  const sameYear = at.getFullYear() === new Date(now).getFullYear()
  return at.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}
