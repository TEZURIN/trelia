import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

import { refreshSession } from './account'
import { Shell } from './components/Shell'
import { ToastHost } from './components/Toast'
import { AuthScreen } from './pages/AuthScreen'
import { refreshFx } from './money/fxStore'
import { ensureDefaults } from './money/model'
import { TodayPage } from './pages/ModulePages'
import { TasksPage } from './tasks/TasksPage'
import { RecoveryCodeScreen } from './pages/RecoveryCodeScreen'
import { VerifyEmailScreen } from './pages/VerifyEmailScreen'
import { useSession } from './session'
import { pendingInvite } from './spaces/actions'
import { purgeExpired } from './trash/actions'
import { LockScreen } from './lock/LockScreen'
import { IntroGate } from './onboarding/Intro'
import { useAppLock } from './lock/state'
import { startSync, stopSync } from './store'
import { ensureNotifyKey } from './reminders/sync'
import { useReminderSync } from './reminders/useReminderSync'

// Редкие экраны — отдельными чанками (их тоже кэширует service worker, офлайн они доступны).
const MoneyPage = lazy(() => import('./money/MoneyPage').then((m) => ({ default: m.MoneyPage })))
const NotesPage = lazy(() => import('./notes/NotesPage').then((m) => ({ default: m.NotesPage })))
const NotePage = lazy(() => import('./notes/NotePage').then((m) => ({ default: m.NotePage })))
const TagPage = lazy(() => import('./pages/TagPage').then((m) => ({ default: m.TagPage })))
const SearchPage = lazy(() => import('./search/SearchPage').then((m) => ({ default: m.SearchPage })))
const ImportPage = lazy(() => import('./import/ImportPage').then((m) => ({ default: m.ImportPage })))
const TrashPage = lazy(() => import('./trash/TrashPage').then((m) => ({ default: m.TrashPage })))
const GroupsPage = lazy(() => import('./spaces/GroupsPage').then((m) => ({ default: m.GroupsPage })))
const JoinSheet = lazy(() => import('./spaces/JoinSheet').then((m) => ({ default: m.JoinSheet })))
const HelpPage = lazy(() => import('./help/HelpPage').then((m) => ({ default: m.HelpPage })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })))

export function App() {
  const s = useSession()
  const lock = useAppLock()
  const [hasInvite] = useState(() => pendingInvite() !== null)
  const userId = s.status === 'in' ? s.session.userId : null

  // Синхронизация — пока пользователь вошёл и подтвердил почту (до кода сервер не принимает данные);
  // после первой — набор по умолчанию (категории, «Наличные»).
  // Ключ эффекта — пользователь, а не объект мастер-ключа: Dexie отдаёт новый Uint8Array при каждом
  // изменении записи сессии, и синхронизация перезапускалась бы на ровном месте.
  const syncUser = s.status === 'in' ? s.session.userId : null
  useReminderSync(s.status === 'in')
  const sessionRef = useRef(s.status === 'in' ? s.session : null)
  sessionRef.current = s.status === 'in' ? s.session : null
  useEffect(() => {
    const session = sessionRef.current
    if (!syncUser || !session) return
    void ensureNotifyKey(session.mk)
    void startSync(session)
      // Срок в корзине вышел — стереть (на любом устройстве, повтор безвреден).
      .then((started) => (started ? Promise.all([ensureDefaults(), refreshFx(), purgeExpired()]) : undefined))
      .catch((e) => console.warn('запуск синхронизации', e))
    return () => stopSync()
  }, [syncUser])

  // Сессию проверяем при запуске и при возвращении в приложение; без сети — работаем дальше.
  useEffect(() => {
    if (!userId || s.status !== 'in') return
    const check = () => void refreshSession(s.session)
    check()
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- проверяем раз на пользователя
  }, [userId])

  return (
    <>
      {s.status === 'loading' ? null : s.status === 'out' ? (
        <AuthScreen key={s.expired?.userId ?? 'new'} expired={s.expired} />
      ) : s.status === 'recovery' ? (
        <RecoveryCodeScreen session={s.session} pending={s.pending} />
      ) : s.status === 'verify' ? (
        <VerifyEmailScreen session={s.session} />
      ) : lock === null ? null : (
        <Suspense fallback={<div className="page" aria-busy="true" />}>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<TodayPage />} />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="notes" element={<NotesPage />} />
              <Route path="money" element={<MoneyPage />} />
              {/* Тег может быть вкладкой нижней панели — панель видна и здесь. */}
              <Route path="tags/:tag" element={<TagPage />} />
            </Route>
            <Route path="notes/:id" element={<NotePage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="settings" element={<SettingsPage session={s.session} />} />
            <Route path="trash" element={<TrashPage />} />
            <Route path="groups" element={<GroupsPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="help/:module" element={<HelpPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          {/* Новый аккаунт — три экрана знакомства (под замком не показываем). */}
          {!lock.locked && <IntroGate />}
          {/* Пришли по ссылке-приглашению — спросить, вступить ли. */}
          {hasInvite && <JoinSheet />}
        </Suspense>
      )}
      <ToastHost />
      {s.status === 'in' && lock?.locked && lock.lock && <LockScreen lock={lock.lock} email={s.session.email} />}
    </>
  )
}
