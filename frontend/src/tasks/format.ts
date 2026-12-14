// Подписи дат для задач: «сегодня», «завтра», «вчера», «5 дек.».
import { todayIso } from '../money/stats'
import { addDays } from './recur'

const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре']

/** «в декабре» — для «К оплате в …». */
export const monthIn = (date: string) => MONTHS_IN[Number(date.slice(5, 7)) - 1]

export function dueLabel(date: string, today = todayIso()): string {
  if (date === today) return 'сегодня'
  if (date === addDays(today, 1)) return 'завтра'
  if (date === addDays(today, -1)) return 'вчера'
  const d = new Date(`${date}T12:00:00`)
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

