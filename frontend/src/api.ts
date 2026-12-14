// HTTP к серверу. Сессия — HttpOnly-cookie; ошибки сервера приходят как {error: {code, message}}.
export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
  get offline() {
    return this.status === 0
  }
}

/** Сервер ответил «не вошли» (сессию закрыли с другого устройства, сменили пароль): кто-то должен
 *  попросить войти снова — иначе приложение молча копит неотправленное. Адреса входа не в счёт. */
let onUnauthorized: (() => void) | null = null
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn
}
const unauthorized = (status: number, path: string) => {
  if (status === 401 && !path.startsWith('/auth/')) onUnauthorized?.()
}

export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'offline', 'Нет связи с сервером. Проверьте интернет.')
  }
  if (res.status === 204) return undefined as T
  const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null
  if (!res.ok) {
    unauthorized(res.status, path)
    const err = data?.error
    throw new ApiError(res.status, err?.code ?? 'http', err?.message ?? `Ошибка сервера (${res.status})`)
  }
  return data as T
}

/** Двоичные данные (вложения): тело запроса и ответа — байты как есть. */
export async function apiBytes(method: 'GET' | 'PUT', path: string, body?: Uint8Array): Promise<Uint8Array> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/octet-stream' } : undefined,
      body: body as BodyInit | undefined,
    })
  } catch {
    throw new ApiError(0, 'offline', 'Нет связи с сервером. Проверьте интернет.')
  }
  if (!res.ok) {
    unauthorized(res.status, path)
    const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null
    throw new ApiError(res.status, data?.error?.code ?? 'http', data?.error?.message ?? `Ошибка сервера (${res.status})`)
  }
  return new Uint8Array(await res.arrayBuffer())
}

/** Текст ошибки для человека. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError || e instanceof Error) return e.message
  return 'Что-то пошло не так.'
}
