// «Напоминания» в профиле: включить на этом устройстве, утренняя сводка, пробное уведомление.
import { useEffect, useState } from 'react'
import { BellRing } from 'lucide-react'

import { errorText } from '../api'
import { SETTINGS_ID } from '../money/palette'
import { newId, save, useObject } from '../store'
import { toast } from '../toast'
import { type PushState, disablePush, enablePush, pushState } from './push'
import { DEFAULT_DIGEST, type ReminderSettings, addTestAlarm, syncAlarms } from './sync'

const STATE_TEXT: Record<PushState, string> = {
  on: 'Включены на этом устройстве',
  off: 'Задачи со временем и утренняя сводка',
  denied: 'Запрещены в настройках браузера — разрешите уведомления для сайта',
  unsupported: 'Этот браузер не умеет получать уведомления',
  'ios-install': 'На iPhone: «Поделиться» → «На экран Домой», затем включите здесь',
}
const DIGEST_TIMES = ['07:00', '08:00', '09:00', '10:00']

export function RemindersCard() {
  const settings = useObject<ReminderSettings & { id: string }>(SETTINGS_ID)
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  // Переключатель встаёт в новое положение сразу; если не вышло — возвращается.
  const [want, setWant] = useState<boolean | null>(null)
  useEffect(() => {
    void pushState().then(setState)
  }, [])
  const digest = settings?.digest_time === undefined ? DEFAULT_DIGEST : settings.digest_time
  const on = state === 'on'
  const canToggle = state === 'on' || state === 'off'

  const toggle = async () => {
    if (busy || !canToggle) return
    setBusy(true)
    setWant(!on)
    try {
      const next = on ? await disablePush() : await enablePush()
      setState(next)
      if (next === 'on') toast('Напоминания включены')
      else if (next === 'denied') toast('Браузер запретил уведомления', { tone: 'error' })
    } catch (e) {
      toast(`Не получилось: ${errorText(e)}`, { tone: 'error' })
      setState(await pushState())
    } finally {
      setBusy(false)
      setWant(null)
    }
  }

  const test = async () => {
    const id = newId()
    addTestAlarm({ id, fireAt: Date.now(), title: 'Так выглядит напоминание', body: 'Текст зашифрован на устройстве — сервер его не видит.', url: '/settings', tag: id })
    const res = await syncAlarms(true)
    toast(res ? 'Пробное напоминание придёт в течение минуты' : 'Нет связи с сервером — попробуйте позже', res ? {} : { tone: 'error' })
  }

  return (
    <div className="card">
      <label className="row switch-line">
        <BellRing size={20} className="row-icon" aria-hidden />
        <div className="grow">
          <div>Напоминания</div>
          <div className="sub">{state ? STATE_TEXT[state] : '…'}</div>
        </div>
        <input type="checkbox" role="switch" aria-label="Напоминания на этом устройстве" checked={want ?? on} disabled={!canToggle} aria-busy={busy} onChange={() => void toggle()} />
      </label>
      {on && (
        <>
          <label className="row indent">
            <div className="grow">
              <div>Утренняя сводка</div>
              <div className="sub">Что сегодня: задачи и платежи</div>
            </div>
            <select
              className="inline-select"
              aria-label="Утренняя сводка"
              value={digest ?? ''}
              onChange={(e) => void save('settings', SETTINGS_ID, { digest_time: e.target.value || null })}
            >
              <option value="">Не нужна</option>
              {DIGEST_TIMES.map((t) => (
                <option key={t} value={t}>
                  в {t}
                </option>
              ))}
            </select>
          </label>
          <button className="row indent" onClick={() => void test()}>
            <div className="grow">Прислать пробное</div>
          </button>
        </>
      )}
    </div>
  )
}
