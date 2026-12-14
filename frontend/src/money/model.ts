// Настройки денег и набор по умолчанию.
import { db } from '../db'
import { firstSyncOk, newId, save, syncNow, useObject } from '../store'
import { DEFAULT_ACCOUNT_ID, DEFAULT_CATEGORIES, SETTINGS_ID } from './palette'

export type MoneySettings = { id: string; main_currency: string; currencies: string[] }
export const DEFAULT_SETTINGS: Omit<MoneySettings, 'id'> = { main_currency: 'RUB', currencies: ['RUB', 'USD', 'EUR'] }

export function useMoneySettings(): MoneySettings {
  const s = useObject<MoneySettings>(SETTINGS_ID)
  return { id: SETTINGS_ID, ...DEFAULT_SETTINGS, ...(s ?? {}) }
}

/** Если у пользователя ещё ничего нет — завести категории, настройки и «Наличные».
 *  Только после успешной синхронизации: иначе набор по умолчанию перезаписал бы то, что пользователь
 *  уже переименовал на другом устройстве. Без связи — попробуем при следующем запуске. */
export async function ensureDefaults(): Promise<void> {
  if (!(await firstSyncOk()) && !(await syncNow())) return
  // Только личные: счета и категории групп не в счёт.
  const anyOf = async (type: string) => (await db.objects.where('type').equals(type).filter((o) => !o.space).count()) > 0
  // Настроек ещё нет — аккаунт новый: при первом входе покажем знакомство (onboarding/Intro.tsx).
  if (!(await db.objects.get(SETTINGS_ID))) await save('settings', SETTINGS_ID, { ...DEFAULT_SETTINGS, intro_pending: true })
  if (!(await anyOf('category'))) {
    for (const c of DEFAULT_CATEGORIES) {
      const { id, ...fields } = c
      await save('category', id, fields)
    }
  }
  if (!(await anyOf('account'))) {
    const s = (await db.objects.get(SETTINGS_ID))?.data as { main_currency?: string } | undefined
    await save('account', DEFAULT_ACCOUNT_ID, { name: 'Наличные', currency: s?.main_currency ?? 'RUB', kind: 'cash', initial: 0, order: 0 })
  }
}

/** Набор для новой группы: категории (новые id — у каждой группы свои) и общий счёт. */
export async function seedSpace(space: string, currency: string): Promise<void> {
  for (const { id: _id, ...fields } of DEFAULT_CATEGORIES) await save('category', newId(), fields, { space })
  await save('account', newId(), { name: 'Общий кошелёк', currency, kind: 'cash', initial: 0, order: 0 }, { space })
}
