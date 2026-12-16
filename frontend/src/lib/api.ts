/** Thin client for the Django API (same origin; Vite proxies /api in development). */

export class ApiError extends Error {
  status: number
  code: string
  params: Record<string, unknown>
  fields: Record<string, unknown>
  /** per-field error codes for validation errors, e.g. { password: ['password_too_common'] } */
  codes: Record<string, unknown>
  constructor(status: number, body: { detail?: string; code?: string; params?: Record<string, unknown>; fields?: Record<string, unknown>; codes?: Record<string, unknown> } | null) {
    super(body?.detail ?? `HTTP ${status}`)
    this.status = status
    this.code = body?.code ?? (status === 0 ? 'network' : 'error')
    this.params = body?.params ?? {}
    this.fields = body?.fields ?? {}
    this.codes = body?.codes ?? {}
  }
}

function cookie(name: string) {
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.split('=')[1]
}

let onUnauthenticated: (() => void) | null = null
/** Called when the server says the session is gone (expired, logged out elsewhere, account blocked). */
export function setUnauthenticatedHandler(fn: () => void) {
  onUnauthenticated = fn
}

async function ensureCsrf() {
  if (!cookie('csrftoken')) await fetch('/api/auth/csrf', { credentials: 'same-origin' })
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export async function api<T = unknown>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  if (method !== 'GET') await ensureCsrf()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRFToken': cookie('csrftoken') ?? '' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, null)
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const err = new ApiError(res.status, data)
    if (err.code === 'not_authenticated' && !path.startsWith('/auth/')) onUnauthenticated?.()
    throw err
  }
  return data as T
}

export const get = <T>(path: string) => api<T>(path)
export const post = <T>(path: string, body?: unknown) => api<T>(path, 'POST', body ?? {})
export const patch = <T>(path: string, body: unknown) => api<T>(path, 'PATCH', body)
export const del = (path: string) => api<void>(path, 'DELETE')

/** Read a picked file as a data URL for JSON upload (images, receipts). */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/**
 * Photo or PDF for upload as a data URL. Camera photos are scaled down (longest side 1600 px, JPEG)
 * so they stay well under the server's 5 MB limit; PDFs and small images are sent as they are.
 */
export async function attachmentDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || file.size < 400 * 1024) return fileToDataUrl(file)
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = reject
      i.src = url
    })
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } catch {
    return fileToDataUrl(file)
  } finally {
    URL.revokeObjectURL(url)
  }
}
