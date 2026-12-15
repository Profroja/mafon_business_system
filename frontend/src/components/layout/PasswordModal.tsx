import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from '@/lib/alert'
import { Lock } from 'lucide-react'
import { Modal } from '../ui/overlays'
import { Button, Field, Input } from '../ui/primitives'
import { post } from '@/lib/api'
import { errorMessage, fieldErrors, toastError } from '@/lib/errors'

/** Lets the signed-in user change their own password (the server checks the current one). */
export function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const blank = { current: '', next: '', confirm: '' }
  const [f, setF] = useState(blank)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const close = () => {
    setF(blank)
    setErrors({})
    onClose()
  }
  const submit = async () => {
    const e: Record<string, string> = {}
    if (!f.current) e.current = t('validation.required')
    if (f.next.length < 8) e.next = t('users.passwordRule')
    else if (f.next !== f.confirm) e.confirm = t('auth.passwordMismatch')
    setErrors(e)
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      await post('/auth/password', { current: f.current, new: f.next })
      toast.success(t('auth.passwordChanged'))
      close()
    } catch (err) {
      const fe = fieldErrors(err)
      setErrors(Object.keys(fe).length ? { current: fe.current ?? '', next: fe.new ?? '' } : { current: errorMessage(err) })
      toastError(err)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onClose={close}
      size="sm"
      title={t('auth.changePassword')}
      footer={
        <>
          <Button variant="secondary" onClick={close}>{t('common.cancel')}</Button>
          <Button onClick={submit} loading={busy}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t('auth.currentPassword')} required error={errors.current}>
          <Input type="password" autoComplete="current-password" icon={Lock} value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} invalid={!!errors.current} autoFocus />
        </Field>
        <Field label={t('users.newPassword')} required error={errors.next} hint={t('users.passwordRule')}>
          <Input type="password" autoComplete="new-password" icon={Lock} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} invalid={!!errors.next} />
        </Field>
        <Field label={t('auth.confirmPassword')} required error={errors.confirm}>
          <Input type="password" autoComplete="new-password" icon={Lock} value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} invalid={!!errors.confirm} />
        </Field>
      </div>
    </Modal>
  )
}
