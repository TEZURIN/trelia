// Вывод ключей из пароля в воркере (kdf.worker.ts). Без поддержки воркеров — в основном потоке.
import { type Kdf, type PasswordKeys, derivePasswordKeys, ready } from './keys'

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { resolve: (k: PasswordKeys) => void; reject: (e: Error) => void }>()

function getWorker(): Worker | null {
  if (worker || typeof Worker === 'undefined') return worker
  worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<{ id: number; keys?: PasswordKeys; error?: string }>) => {
    const w = waiting.get(e.data.id)
    if (!w) return
    waiting.delete(e.data.id)
    if (e.data.keys) w.resolve(e.data.keys)
    else w.reject(new Error(e.data.error ?? 'kdf'))
  }
  return worker
}

export async function derivePasswordKeysAsync(password: string, kdf: Kdf): Promise<PasswordKeys> {
  const w = getWorker()
  if (!w) {
    await ready()
    return derivePasswordKeys(password, kdf)
  }
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    w.postMessage({ id, password, kdf })
  })
}
