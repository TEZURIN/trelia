// Всё, на что можно сослаться через [[…]]: заметки, задачи, проекты, счета, категории.
import { useMemo } from 'react'

import type { Account, Category } from '../money/stats'
import { useObjects } from '../store'
import type { Project, Task } from '../tasks/lists'
import type { Note } from './model'
import type { LinkTarget } from './render'

export function useLinkTargets(): LinkTarget[] {
  const notes = useObjects<Note>('note')
  const tasks = useObjects<Task>('task')
  const projects = useObjects<Project>('project')
  const accounts = useObjects<Account>('account')
  const categories = useObjects<Category>('category')
  return useMemo(() => build(notes ?? [], tasks ?? [], projects ?? [], accounts ?? [], categories ?? []), [notes, tasks, projects, accounts, categories])
}

function build(notes: Note[], tasks: Task[], projects: Project[], accounts: Account[], categories: Category[]): LinkTarget[] {
  return [
    ...notes.filter((n) => n.title?.trim()).map((n) => ({ kind: 'note' as const, id: n.id, title: n.title })),
    ...tasks.filter((t) => !t.done_at && !t.parent_id).map((t) => ({ kind: 'task' as const, id: t.id, title: t.title })),
    ...projects.map((p) => ({ kind: 'project' as const, id: p.id, title: p.name })),
    ...accounts.filter((a) => !a.archived).map((a) => ({ kind: 'account' as const, id: a.id, title: a.name })),
    ...categories.map((c) => ({ kind: 'category' as const, id: c.id, title: c.name })),
  ]
}
