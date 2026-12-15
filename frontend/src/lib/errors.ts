import i18n from '@/i18n'
import { toast } from './alert'
import { ApiError } from './api'

const t = (k: string, o?: Record<string, unknown>) => i18n.t(k, o)

/** Human message for an API error, in the user's language when we know the code. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'validation') return validationMessages(e)[0]?.message ?? (e.message || t('errors.generic'))
    const key = `errors.${e.code}`
    if (i18n.exists(key)) return t(key, e.params)
    if (e.status === 403) return t('errors.forbidden')
    if (e.status >= 500) return t('errors.server')
    return e.message || t('errors.generic')
  }
  return t('errors.generic')
}

/**
 * Every message in a validation error, translated when we know its code
 * (errors.v.<field>_<code> first, then errors.v.<code>), otherwise the server's text.
 */
export function validationMessages(e: ApiError): { field: string; message: string }[] {
  const out: { field: string; message: string }[] = []
  for (const [field, raw] of Object.entries(e.fields)) {
    const msgs = Array.isArray(raw) ? raw.map(String) : [String(raw)]
    const codes = e.codes[field]
    const codeList = Array.isArray(codes) ? codes.map(String) : []
    msgs.forEach((m, i) => {
      const code = codeList[i]
      const key = code && [`errors.v.${field}_${code}`, `errors.v.${code}`].find((k) => i18n.exists(k))
      out.push({ field, message: key ? t(key) : m })
    })
  }
  return out
}

/** Pop up the error. For a rejected form, the popup lists everything that needs fixing. */
export function toastError(e: unknown) {
  if (e instanceof ApiError && e.code === 'validation') {
    const msgs = [...new Set(validationMessages(e).map((x) => x.message))]
    if (msgs.length) return toast.error(t('errors.fixTitle'), { list: msgs })
  }
  toast.error(errorMessage(e))
}

/** First message per field (keys are camelCase, matching our form fields), translated like the popup. */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError) || e.code !== 'validation') return {}
  const out: Record<string, string> = {}
  for (const { field, message } of validationMessages(e)) out[field] ??= message
  return out
}
