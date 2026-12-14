// «Первые шаги» (макет docs/mockups/onboarding.html, вариант 1Б): шаги отмечаются по данным, а не по нажатию —
// записал трату любым способом, и шаг закрыт. Первый шаг («Создать аккаунт») готов сразу: начатое легче закончить.

export type StepId = 'account' | 'expense' | 'task' | 'note' | 'reminders'
export type PushInfo = 'on' | 'off' | 'denied' | 'unsupported' | 'ios-install' | null

export type StepFacts = {
  txns: { kind?: string }[]
  tasks: { amount?: number | null }[]
  notes: { text?: string }[]
  /** Напоминания включены хоть на одном устройстве (общие настройки). */
  reminders: boolean
  /** Что умеет это устройство: null — ещё не узнали. */
  push: PushInfo
}

export type Step = { id: StepId; title: string; hint: string; done: boolean }

export function firstSteps(f: StepFacts): Step[] {
  // Где уведомлений нет вовсе (браузер не умеет), шаг не держит карточку открытой.
  const pushDone = f.reminders || f.push === 'on' || f.push === 'unsupported'
  const pushHint =
    f.push === 'ios-install'
      ? 'Сначала: «Поделиться» → «На экран „Домой“»'
      : f.push === 'denied'
        ? 'Уведомления запрещены — разрешите их для сайта в настройках браузера'
        : f.push === 'unsupported'
          ? 'Этот браузер уведомления не получает'
          : 'Чтобы задачи и платежи не забывались'
  return [
    { id: 'account', title: 'Создать аккаунт', hint: 'Готово, вы здесь', done: true },
    { id: 'expense', title: 'Записать трату одной строкой', hint: 'Например, «кофе 250» — категорию поймёт само', done: f.txns.some((t) => t.kind === 'expense' || t.kind === 'income') },
    { id: 'task', title: 'Поставить задачу на завтра', hint: '«завтра в 9 позвонить маме»', done: f.tasks.some((t) => !t.amount) },
    { id: 'note', title: 'Записать мысль в заметку дня', hint: 'Как прошёл день, что придумали, что не забыть', done: f.notes.some((n) => !!n.text?.trim()) },
    { id: 'reminders', title: 'Включить напоминания', hint: pushHint, done: pushDone },
  ]
}
