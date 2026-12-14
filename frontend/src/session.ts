import { useLiveQuery } from 'dexie-react-hooks'

import { type PendingRecovery, type Session, getMeta } from './db'

export type SessionState =
  | { status: 'loading' }
  | { status: 'out'; expired?: Session }
  | { status: 'recovery'; session: Session; pending: PendingRecovery }
  | { status: 'verify'; session: Session }
  | { status: 'in'; session: Session }

/** Состояние входа из локальной базы — меняется сразу после входа, выхода и смены настроек. */
export function useSession(): SessionState {
  const data = useLiveQuery(async () => ({
    session: await getMeta<Session>('session'),
    pending: await getMeta<PendingRecovery>('pendingRecovery'),
  }))
  if (!data) return { status: 'loading' }
  const { session, pending } = data
  if (!session) return { status: 'out' }
  if (session.expired) return { status: 'out', expired: session }
  if (pending) return { status: 'recovery', session, pending }
  if (session.emailVerified === false) return { status: 'verify', session }
  return { status: 'in', session }
}
