// Короткие уведомления внизу экрана (принципы Sonner): toast('Сохранено') или с действием «Отменить».
export type ToastAction = { label: string; onClick: () => void }
export type ToastItem = { id: number; text: string; action?: ToastAction; tone?: 'error' }

type Listener = (t: ToastItem) => void
let listener: Listener | null = null
let nextId = 1

export function toast(text: string, opts: { action?: ToastAction; tone?: 'error' } = {}) {
  listener?.({ id: nextId++, text, ...opts })
}

export function setToastListener(l: Listener | null) {
  listener = l
}
