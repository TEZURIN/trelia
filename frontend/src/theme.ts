// Тема: День / Ночь / Как в системе. Выбор хранится на этом устройстве (localStorage).
export type Theme = 'system' | 'light' | 'dark'
const KEY = 'app:theme'

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY)
    return t === 'light' || t === 'dark' ? t : 'system'
  } catch {
    return 'system'
  }
}

export function applyTheme(theme: Theme = getTheme()) {
  const root = document.documentElement
  if (theme === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', theme)
  // Цвет строки состояния — по фону страницы (для явно выбранной темы обе метки получают один цвет).
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    if (theme === 'system') m.content = m.media.includes('dark') ? '#0e1112' : '#f7f9f8'
    else m.content = bg
  })
}

export function setTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch {
    /* приватный режим — тема просто не запомнится */
  }
  applyTheme(theme)
}
