import { describe, expect, it } from 'vitest'

import { type StepFacts, firstSteps } from './steps'

const empty: StepFacts = { txns: [], tasks: [], notes: [], reminders: false, push: 'off' }
const done = (f: Partial<StepFacts>) => Object.fromEntries(firstSteps({ ...empty, ...f }).map((s) => [s.id, s.done]))

describe('«Первые шаги»', () => {
  it('новый аккаунт: готов только первый шаг', () => {
    expect(done({})).toEqual({ account: true, expense: false, task: false, note: false, reminders: false })
  })

  it('шаги закрываются по данным', () => {
    const d = done({ txns: [{ kind: 'expense' }], tasks: [{ amount: null }], notes: [{ text: 'привет' }], reminders: true })
    expect(Object.values(d).every(Boolean)).toBe(true)
  })

  it('перевод — не трата, платёж — не задача, пустая заметка — не заметка', () => {
    const d = done({ txns: [{ kind: 'transfer' }], tasks: [{ amount: 600 }], notes: [{ text: '  \n' }] })
    expect(d).toMatchObject({ expense: false, task: false, note: false })
  })

  it('напоминания: включены на другом устройстве или браузер их не умеет — шаг не держит карточку', () => {
    expect(done({ reminders: true }).reminders).toBe(true)
    expect(done({ push: 'unsupported' }).reminders).toBe(true)
    expect(done({ push: 'ios-install' }).reminders).toBe(false)
    expect(firstSteps({ ...empty, push: 'ios-install' }).at(-1)!.hint).toContain('На экран')
  })
})
