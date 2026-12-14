// Будильники следуют за задачами: изменились задачи или настройки — через 1,5 с набор уходит на сервер.
// Раз в час — тоже (утренняя сводка на новый день), и при появлении сети. Заодно — свежесть курсов валют.
import { useEffect } from 'react'

import { refreshFx } from '../money/fxStore'
import { SETTINGS_ID } from '../money/palette'
import { firstSyncOk, syncNow, useObject, useObjects } from '../store'
import { syncAlarms } from './sync'

/** Только после первой синхронизации: новое устройство без задач иначе стёрло бы будильники остальных. */
const safeSync = async () => {
  if ((await firstSyncOk()) || (await syncNow())) await syncAlarms()
}

export function useReminderSync(active: boolean) {
  const tasks = useObjects('task')
  const settings = useObject(SETTINGS_ID)
  useEffect(() => {
    if (!active || tasks === undefined) return
    const t = setTimeout(() => void safeSync(), 1500)
    return () => clearTimeout(t)
  }, [active, tasks, settings])
  useEffect(() => {
    if (!active) return
    const onOnline = () => {
      void safeSync()
      void refreshFx()
    }
    window.addEventListener('online', onOnline)
    const hourly = setInterval(() => {
      void safeSync()
      void refreshFx()
    }, 3600_000)
    return () => {
      window.removeEventListener('online', onOnline)
      clearInterval(hourly)
    }
  }, [active])
}
