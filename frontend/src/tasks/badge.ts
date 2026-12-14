// Число на значке приложения (Badging API): просроченные задачи и задачи на сегодня — как счётчик
// у «Сегодня». Работает у установленного приложения: Android, компьютер, iPhone (с iOS 16.4, если
// разрешены уведомления). Не умеет браузер — тихо ничего не делаем.
import { useEffect, useState } from 'react'

import { todayIso } from '../money/stats'
import { useObjects } from '../store'
import { type Task, splitToday } from './lists'

export function badgeCount(tasks: Task[], today: string): number {
  const { overdue, today: due } = splitToday(tasks, today)
  return overdue.length + due.length
}

export function useTaskBadge() {
  const tasks = useObjects<Task>('task')
  // Вернулись в приложение на следующий день — пересчитать.
  const [day, setDay] = useState(todayIso())
  useEffect(() => {
    const check = () => document.visibilityState === 'visible' && setDay(todayIso())
    document.addEventListener('visibilitychange', check)
    const t = setInterval(check, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      clearInterval(t)
    }
  }, [])
  const n = tasks ? badgeCount(tasks, day) : null
  useEffect(() => {
    if (n === null || !('setAppBadge' in navigator)) return
    ;(n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => undefined)
  }, [n])
}
