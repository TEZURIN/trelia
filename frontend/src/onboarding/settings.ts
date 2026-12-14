// Знакомство и справка в общих настройках (синхронизируются): что уже показано этому пользователю.
// intro_pending — новый аккаунт ещё не видел слайды (ставит ensureDefaults при создании настроек);
// first_steps — карточка «Первые шаги» убрана: 'hidden' — скрыли, 'done' — прошли все шаги;
// help_seen — разделы, где уже открывали «?» (до этого кнопка подсвечена).
import { SETTINGS_ID } from '../money/palette'
import { save, useObject } from '../store'

export type GuideSettings = { id: string; intro_pending?: boolean; first_steps?: 'hidden' | 'done' | null; help_seen?: string[]; reminders?: boolean }

/** undefined — настройки ещё читаются или не пришли с сервера: ничего не показываем. */
export function useGuideSettings(): GuideSettings | undefined {
  return useObject<GuideSettings>(SETTINGS_ID) ?? undefined
}

export const saveGuide = (patch: Partial<Omit<GuideSettings, 'id'>>) => save('settings', SETTINGS_ID, patch)
