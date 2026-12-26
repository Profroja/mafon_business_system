import { brandIcon } from '@/lib/brandIcons'
import { brandParts, loadBrand, useBrand } from '@/lib/brand'
import { useState, type FormEvent, useEffect } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff, Lock, LogIn, User as UserIcon } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Field, Input } from '@/components/ui/primitives'
import { Modal } from '@/components/ui/overlays'
import { useCurrentUser, useSession } from '@/store/session'
import { errorMessage } from '@/lib/errors'

function BrandMark() {
  const b = brandParts(useBrand((s) => s.name))
  const Icon = brandIcon(useBrand((s) => s.icon))
  return (
    <div className="flex items-center justify-center gap-4">
      <span className="relative grid size-13 place-items-center rounded-2xl bg-navy-900" aria-hidden>
        <Icon className="size-7 text-white" strokeWidth={2.2} />
        <span className="absolute bottom-1.5 h-[3px] w-6 rounded-full bg-amber-500" />
      </span>
      <div className="leading-tight">
        <p className="text-[26px] font-bold tracking-wide text-navy-900">{b.main}</p>
        <p className="text-[15px] font-medium tracking-[0.2em] text-slate-600">{b.rest}</p>
      </div>
    </div>
  )
}

export default function Login() {
  useEffect(() => {
    loadBrand()
  }, [])
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const login = useSession((s) => s.login)
  const current = useCurrentUser()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [remember, setRemember] = useState(true)
  const [errors, setErrors] = useState<{ username?: string; password?: string; form?: string }>({})
  const [loading, setLoading] = useState(false)
  const [forgot, setForgot] = useState(false)

  if (current) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs: typeof errors = {}
    if (!username.trim()) errs.username = t('validation.usernameRequired')
    if (!password) errs.password = t('validation.passwordRequired')
    setErrors(errs)
    if (Object.keys(errs).length) return
    setLoading(true)
    try {
      const u = await login(username.trim(), password, remember)
      toast.success(t('auth.welcomeToast', { name: u.name.split(' ')[0] }))
      const from = (location.state as { from?: string } | null)?.from
      navigate(from && from !== '/login' ? from : '/', { replace: true })
    } catch (err) {
      setErrors({ form: errorMessage(err) })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-navy-900">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(69,107,166,0.28),transparent_65%)]" />

      <div className="relative flex min-h-dvh flex-col px-4 py-6 sm:px-10">
        <div className="flex flex-1 flex-col items-center justify-center py-10">
          <div className="w-full max-w-[480px] rounded-2xl bg-white p-6 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.45)] sm:p-9">
            <BrandMark />
            <div className="my-6 h-px bg-line" />
            <h1 className="mb-5 text-center text-[20px] font-semibold text-navy-900">{t('auth.loginTitle')}</h1>

            <form onSubmit={submit} className="space-y-4" noValidate>
              {errors.form && <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] text-red-700">{errors.form}</div>}
              <Field error={errors.username}>
                <Input
                  icon={UserIcon}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t('auth.username')}
                  aria-label={t('auth.username')}
                  autoComplete="username"
                  invalid={!!errors.username}
                  className="h-12"
                  autoFocus
                />
              </Field>
              <Field error={errors.password}>
                <div className="relative">
                  <Input
                    icon={Lock}
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.password')}
                    aria-label={t('auth.password')}
                    autoComplete="current-password"
                    invalid={!!errors.password}
                    className="h-12 pr-11"
                  />
                  <button
                    type="button"
                    aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
                    onClick={() => setShow(!show)}
                    className="absolute top-1/2 right-2.5 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-slate-500 hover:text-slate-800"
                  >
                    {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                  </button>
                </div>
              </Field>
              <div className="flex items-center justify-between text-[13.5px]">
                <label className="flex cursor-pointer items-center gap-2 text-slate-600">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 rounded border-slate-300 accent-navy-800" />
                  {t('auth.remember')}
                </label>
                <button type="button" onClick={() => setForgot(true)} className="cursor-pointer font-medium text-navy-700 hover:underline">
                  {t('auth.forgot')}
                </button>
              </div>
              <Button type="submit" size="lg" className="h-12 w-full text-[15px]" loading={loading} icon={LogIn}>
                {t('auth.submit')}
              </Button>
            </form>
          </div>
        </div>
      </div>

      <Modal open={forgot} onClose={() => setForgot(false)} title={t('auth.forgotTitle')} size="sm" footer={<Button onClick={() => setForgot(false)}>{t('common.close')}</Button>}>
        <p className="text-sm leading-relaxed text-slate-600">{t('auth.forgotAskAdmin')}</p>
      </Modal>
    </div>
  )
}
