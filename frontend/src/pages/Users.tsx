import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Ban, Eye, EyeOff, KeyRound, Lock, LockOpen, Pencil, Plus, ShieldCheck, UserCheck, UserX, Users as UsersIcon } from 'lucide-react'
import { Users as HdrUsers } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Badge, Button, Card, Field, Input, PageHeader, Select, CardHeader } from '@/components/ui/primitives'
import { KpiCard } from '@/components/ui/KpiCard'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { FilterSelect, SearchBox, Toolbar } from '@/components/ui/Toolbar'
import { ConfirmDialog, Modal } from '@/components/ui/overlays'
import { RoleBadge, useLookups } from '@/components/domain'
import { fieldErrors, toastError } from '@/lib/errors'
import { navGroups } from '@/lib/nav'
import { useData } from '@/store/data'
import { ALL_PAGES, companyWide, pagesFor, roleAccess, useCurrentUser, useSession } from '@/store/session'
import type { NavKey, Role, User } from '@/data/types'
import { cn, fmtDate, num, timeAgo } from '@/lib/utils'

const ROLES: Role[] = ['admin', 'accountant', 'auditor', 'branch_manager', 'sales', 'storekeeper']

export default function Users() {
  const { t } = useTranslation()
  const me = useCurrentUser()!
  const L = useLookups()
  const users = useData((s) => s.users)
  const branches = useData((s) => s.branches)
  const updateUser = useData((s) => s.updateUser)

  const [q, setQ] = useState('')
  const [role, setRole] = useState('all')
  const [branch, setBranch] = useState('all')
  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [perms, setPerms] = useState<User | null>(null)
  const [blocking, setBlocking] = useState<User | null>(null)

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return users.filter(
      (u) =>
        (role === 'all' || u.role === role) &&
        (branch === 'all' || u.branchId === branch || (branch === 'none' && !u.branchId)) &&
        (!s || u.name.toLowerCase().includes(s) || u.username.includes(s) || u.email.includes(s)),
    )
  }, [users, q, role, branch])

  const columns: Column<User>[] = [
    {
      key: 'name',
      header: t('users.name'),
      render: (u) => (
        <div>
          <p className="font-medium text-slate-900">
            {u.name}
            {u.id === me.id && <span className="ml-1.5 rounded bg-navy-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-navy-700">{t('users.you')}</span>}
          </p>
          <p className="mt-0.5 text-xs font-medium text-navy-700 lg:hidden">{L.branch(u.branchId)?.name ?? t('users.allBranchesAccess')}</p>
        </div>
      ),
      sortValue: (u) => u.name,
    },
    { key: 'username', header: t('users.username'), render: (u) => <span className="font-mono text-[12.5px] text-slate-600">{u.username}</span>, sortValue: (u) => u.username, hideBelow: '2xl' },
    {
      key: 'role',
      header: t('users.role'),
      render: (u) => (
        <div className="flex items-center gap-1.5">
          <RoleBadge role={u.role} />
          {u.permissions && (
            <span title={t('users.customAccess')} className="grid size-5 place-items-center rounded-full bg-amber-100 text-amber-700">
              <KeyRound className="size-3" />
            </span>
          )}
        </div>
      ),
      sortValue: (u) => u.role,
    },
    {
      key: 'branch',
      header: t('users.branch'),
      render: (u) => L.branch(u.branchId)?.name ?? <span className="text-slate-400">{t('users.allBranchesAccess')}</span>,
      sortValue: (u) => L.branch(u.branchId)?.name ?? '0',
      hideBelow: 'lg',
    },
    {
      key: 'status',
      header: t('users.status'),
      render: (u) => <Badge tone={u.status === 'active' ? 'green' : 'red'}>{t(u.status === 'active' ? 'users.activeS' : 'users.blockedS')}</Badge>,
      sortValue: (u) => u.status,
    },
    { key: 'added', header: t('users.added'), render: (u) => fmtDate(u.createdAt), sortValue: (u) => u.createdAt, hideBelow: '2xl' },
    { key: 'login', header: t('users.lastLogin'), render: (u) => (u.lastLogin ? timeAgo(u.lastLogin) : t('users.never')), sortValue: (u) => u.lastLogin ?? '', hideBelow: '2xl' },
    {
      key: 'act',
      header: t('common.actions'),
      align: 'right',
      render: (u) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {u.id !== me.id ? (
            <Button
              size="sm"
              variant="outline"
              icon={u.status === 'active' ? Ban : LockOpen}
              onClick={() => setBlocking(u)}
              className={cn('w-28', u.status === 'active' ? 'text-red-600 hover:bg-red-50' : 'text-emerald-700 hover:bg-emerald-50')}
            >
              {u.status === 'active' ? t('users.block') : t('users.unblock')}
            </Button>
          ) : (
            <span className="w-28" />
          )}
          <IconBtn title={t('users.edit')} onClick={() => setEditing(u)}>
            <Pencil className="size-4" />
          </IconBtn>
          {u.role !== 'admin' ? (
            <IconBtn title={t('users.permissions')} onClick={() => setPerms(u)}>
              <KeyRound className="size-4" />
            </IconBtn>
          ) : (
            <span className="size-8" />
          )}
        </div>
      ),
    },
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('users.title')}
        subtitle={t('users.subtitle')}
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            {t('users.new')}
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <KpiCard label={t('users.total')} value={num(users.length)} icon={UsersIcon} accent="navy" />
        <KpiCard label={t('users.activeCount')} value={num(users.filter((u) => u.status === 'active').length)} icon={UserCheck} accent="green" />
        <KpiCard label={t('users.blockedCount')} value={num(users.filter((u) => u.status === 'blocked').length)} icon={UserX} accent="red" />
      </div>

      <Card>
        <CardHeader tone="violet" icon={HdrUsers} title={t('nav.users')} subtitle={t('reports.rowCount', { count: rows.length })} />
        <Toolbar>
          <SearchBox value={q} onChange={setQ} placeholder={t('users.searchPh')} />
          <FilterSelect value={role} onChange={setRole}>
            <option value="all">
              {t('users.role')}: {t('common.all')}
            </option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect value={branch} onChange={setBranch}>
            <option value="all">{t('common.allBranches')}</option>
            <option value="none">{t('users.noBranch')}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </FilterSelect>
        </Toolbar>
        <DataTable rows={rows} columns={columns} rowKey={(u) => u.id} onRowClick={(u) => setEditing(u)} pageSize={12} serial />
      </Card>

      {editing && <UserModal user={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {perms && <PermissionsModal user={perms} onClose={() => setPerms(null)} />}
      {blocking && (
        <ConfirmDialog
          open
          onClose={() => setBlocking(null)}
          tone={blocking.status === 'active' ? 'danger' : 'success'}
          title={t(blocking.status === 'active' ? 'users.blockTitle' : 'users.unblockTitle', { name: blocking.name })}
          message={t(blocking.status === 'active' ? 'users.blockText' : 'users.unblockText')}
          confirmLabel={t(blocking.status === 'active' ? 'users.block' : 'users.unblock')}
          onConfirm={async () => {
            const next = blocking.status === 'active' ? 'blocked' : 'active'
            await updateUser(blocking.id, { status: next })
            toast.success(t(next === 'blocked' ? 'users.blocked' : 'users.unblocked', { name: blocking.name }))
          }}
        />
      )}
    </div>
  )
}

function IconBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      title={title}
      onClick={onClick}
      className={cn('grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 transition', danger ? 'hover:bg-red-50 hover:text-red-600' : 'hover:bg-slate-100 hover:text-slate-800')}
    >
      {children}
    </button>
  )
}

function UserModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const { t } = useTranslation()
  const users = useData((s) => s.users)
  const branches = useData((s) => s.branches)
  const addUser = useData((s) => s.addUser)
  const updateUser = useData((s) => s.updateUser)
  const [f, setF] = useState({
    name: user?.name ?? '',
    username: user?.username ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    role: user?.role ?? ('sales' as Role),
    branchId: user?.branchId ?? branches[0]?.id ?? '',
    password: '',
  })
  const [showPw, setShowPw] = useState(false)
  const [busy, setBusy] = useState(false)
  const me = useCurrentUser()
  const setSessionUser = useSession((s) => s.setUser)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const wide = companyWide(f.role)

  const submit = async () => {
    const e: Record<string, string> = {}
    if (!f.name.trim()) e.name = t('validation.required')
    if (!/^[a-z0-9._]{3,}$/.test(f.username)) e.username = t('users.usernameRule')
    else if (users.some((u) => u.username === f.username && u.id !== user?.id)) e.username = t('users.usernameTaken')
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = t('validation.invalidEmail')
    if (!wide && !f.branchId) e.branchId = t('users.needBranch')
    if (!user && !f.password) e.password = t('validation.required')
    else if (f.password && f.password.length < 8) e.password = t('users.passwordRule')
    setErrors(e)
    if (Object.keys(e).length) return
    const data = { name: f.name.trim(), username: f.username, email: f.email.trim(), phone: f.phone.trim(), role: f.role, branchId: wide ? null : f.branchId }
    setBusy(true)
    try {
      if (user) {
        const saved = await updateUser(user.id, f.password ? { ...data, password: f.password } : data)
        if (saved.id === me?.id) setSessionUser(saved)
      } else await addUser({ ...data, password: f.password })
      toast.success(t('users.saved', { name: data.name }))
      onClose()
    } catch (err) {
      setErrors(fieldErrors(err))
      toastError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={user ? t('users.edit') : t('users.new')}
      subtitle={user?.email}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={submit} loading={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('users.name')} required error={errors.name} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} invalid={!!errors.name} autoFocus />
        </Field>
        <Field label={t('users.username')} required error={errors.username}>
          <Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/\s/g, '') })} invalid={!!errors.username} className="font-mono" />
        </Field>
        <Field label={t('common.email')} hint={t('common.optional')} error={errors.email}>
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} invalid={!!errors.email} />
        </Field>
        <Field label={t('common.phone')}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="+255 7XX XXX XXX" />
        </Field>
        <Field label={t('users.role')} required hint={t('users.roleHint')}>
          <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`roles.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('users.branch')} required={!wide} error={errors.branchId} className="sm:col-span-2">
          {wide ? (
            <div className="flex h-10 items-center gap-2 rounded-lg bg-navy-50/60 px-3 text-sm text-navy-800">
              <ShieldCheck className="size-4" />
              {t('users.allBranchesAccess')}
            </div>
          ) : (
            <Select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} invalid={!!errors.branchId}>
              {!branches.length && <option value="">{t('users.noBranchesYet')}</option>}
              {[...branches]
                .sort((a, b) => (a.type === 'main' ? -1 : b.type === 'main' ? 1 : a.name.localeCompare(b.name)))
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.type === 'main' ? t('branches.mainStore') : t('branches.typeBranch')}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field
          label={user ? t('users.newPassword') : t('users.password')}
          required={!user}
          error={errors.password}
          hint={user ? t('users.newPasswordHint') : t('users.passwordHint')}
          className="sm:col-span-2"
        >
          <div className="relative">
            <Input
              type={showPw ? 'text' : 'password'}
              autoComplete="new-password"
              value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })}
              invalid={!!errors.password}
              icon={Lock}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPw(!showPw)}
              aria-label={t(showPw ? 'auth.hidePassword' : 'auth.showPassword')}
              className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-slate-400 hover:text-slate-700"
            >
              {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
      </div>
    </Modal>
  )
}

function PermissionsModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { t } = useTranslation()
  const updateUser = useData((s) => s.updateUser)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<NavKey[]>(pagesFor(user))
  const defaults = roleAccess[user.role]
  const toggle = (k: NavKey) => setSelected((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  const isDefault = selected.length === defaults.length && defaults.every((k) => selected.includes(k))

  return (
    <Modal
      open
      onClose={onClose}
      title={t('users.permissions')}
      subtitle={`${user.name} · ${t(`roles.${user.role}`)}`}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" disabled={isDefault} onClick={() => setSelected(defaults)}>
            {t('users.resetToRole')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await updateUser(user.id, { permissions: isDefault ? null : ALL_PAGES.filter((k) => selected.includes(k)) })
                toast.success(t('users.permSaved', { name: user.name }))
                onClose()
              } catch (e) {
                toastError(e)
              } finally {
                setBusy(false)
              }
            }}
          >
            {t('common.saveChanges')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-slate-500">{t('users.permHint')}</p>
      <div className="space-y-4">
        {navGroups.map((g) => (
          <div key={g.key}>
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{t(`navGroups.${g.key}`)}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.items.map((i) => {
                const on = selected.includes(i.key)
                const locked = i.key === 'dashboard' || ((i.key === 'users' || i.key === 'settings') && user.role !== 'admin')
                return (
                  <label
                    key={i.key}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5 text-[13px] transition',
                      on ? 'border-navy-300 bg-navy-50/50 text-navy-900' : 'border-slate-200 text-slate-600',
                      locked && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <input type="checkbox" checked={on} disabled={locked} onChange={() => toggle(i.key)} className="size-4 accent-navy-800" />
                    <i.icon className="size-4 text-slate-400" />
                    <span className="flex-1">{t(`nav.${i.key}`)}</span>
                    {defaults.includes(i.key) && <span className="text-[10.5px] text-slate-400">{t('users.default')}</span>}
                  </label>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
