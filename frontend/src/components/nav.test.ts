import { describe, expect, it } from 'vitest'

import { DEFAULT_TABS, INBOX, MAX_TABS, type NavLookup, TODAY_TAB, activeTab, cleanTabs, moveTab, resolveTab } from './nav'

const look: NavLookup = {
  projects: new Map([['p1', { name: 'Ремонт', color: 'orange' }]]),
  notebooks: new Map([['b1', { name: 'Работа' }]]),
}
const tabs = (keys: string[]) => [TODAY_TAB, ...keys.map((k) => resolveTab(k, look)!).filter(Boolean)]

describe('нижняя панель', () => {
  it('без настройки — Задачи · Заметки · Деньги', () => {
    expect(cleanTabs(undefined)).toEqual(DEFAULT_TABS)
    expect(cleanTabs('мусор')).toEqual(DEFAULT_TABS)
  })

  it('отбрасывает мусор, повторы и лишнее сверх предела', () => {
    expect(cleanTabs(['money', 'money', 42, 'today', 'calendar', 'project:p1', 'tag:дом', 'notebook:b1', 'notes'])).toEqual(['money', 'project:p1', 'tag:дом', 'notebook:b1'])
    expect(cleanTabs(['tasks', 'notes', 'money', 'tag:a', 'tag:b']).length).toBe(MAX_TABS)
  })

  it('проект, блокнот и тег ведут на свои адреса; удалённые не показываются', () => {
    expect(resolveTab('project:p1', look)).toMatchObject({ to: '/tasks?project=p1', label: 'Ремонт', color: 'orange' })
    expect(resolveTab(`project:${INBOX}`, look)).toMatchObject({ label: 'Входящие' })
    expect(resolveTab('notebook:b1', look)).toMatchObject({ to: '/notes?book=b1', label: 'Работа' })
    expect(resolveTab('tag:ремонт', look)!.to).toBe(`/tags/${encodeURIComponent('ремонт')}`)
    expect(resolveTab('project:нет', look)).toBeNull()
    expect(resolveTab('notebook:нет', look)).toBeNull()
  })

  it('горит точная вкладка, иначе — раздел; «Сегодня» только на главной', () => {
    const t = tabs(['tasks', 'project:p1', 'tag:ремонт'])
    expect(activeTab(t, '/', '')).toBe('today')
    expect(activeTab(t, '/tasks', '')).toBe('tasks')
    expect(activeTab(t, '/tasks', '?project=p1')).toBe('project:p1')
    expect(activeTab(t, '/tasks', '?project=другой')).toBe('tasks')
    expect(activeTab(t, `/tags/${encodeURIComponent('ремонт')}`, '')).toBe('tag:ремонт')
    expect(activeTab(t, '/tags/дача', '')).toBeNull()
    expect(activeTab(t, '/money', '')).toBeNull()
    expect(activeTab(tabs(['notes']), '/notes', '?book=b1')).toBe('notes')
  })

  it('порядок меняется на шаг, края не выходят за список', () => {
    expect(moveTab(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveTab(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
    expect(moveTab(['a', 'b'], 'x', 1)).toEqual(['a', 'b'])
  })
})
