// Argon2id в отдельном потоке: на телефоне это ~1 с, интерфейс не должен замирать.
import { type Kdf, derivePasswordKeys, ready } from './keys'

self.onmessage = async (e: MessageEvent<{ id: number; password: string; kdf: Kdf }>) => {
  const { id, password, kdf } = e.data
  try {
    await ready()
    const keys = derivePasswordKeys(password, kdf)
    self.postMessage({ id, keys }, { transfer: [keys.kek.buffer, keys.authKey.buffer] })
  } catch (err) {
    self.postMessage({ id, error: String(err) })
  }
}
