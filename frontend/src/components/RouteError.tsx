import { useEffect } from 'react'
import { useRouteError } from 'react-router'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { isStaleChunk, reloadForNewVersion } from '@/lib/reload'

/** Shown instead of the router's developer error page */
export function RouteError() {
  const err = useRouteError()
  const { t } = useTranslation()
  const stale = isStaleChunk(err)
  useEffect(() => {
    if (stale) reloadForNewVersion()
  }, [stale])
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50 p-6">
      <div className="max-w-sm rounded-2xl border border-line bg-white p-6 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">{t(stale ? 'appError.updatedTitle' : 'appError.title')}</h1>
        <p className="mt-2 text-sm text-slate-600">{t(stale ? 'appError.updatedText' : 'appError.text')}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-navy-800 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-900"
        >
          <RefreshCw className="size-4" />
          {t('appError.reload')}
        </button>
      </div>
    </div>
  )
}
