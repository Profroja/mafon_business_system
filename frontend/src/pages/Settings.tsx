import { BRAND_ICONS } from '@/lib/brandIcons'
import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Bell, Moon, Building, ChevronRight, Coins, Languages, Plus, Receipt, Ruler, Save, Store, Tags, Trash2, UserCog } from 'lucide-react'
import { toast } from '@/lib/alert'
import { Button, Card, Field, Input, PageHeader, Textarea, Toggle, CardHeader } from '@/components/ui/primitives'
import { ConfirmDialog } from '@/components/ui/overlays'
import { CategoryIcon } from '@/components/domain'
import { useData } from '@/store/data'
import { loc } from '@/i18n'
import { cn } from '@/lib/utils'
import { toastError } from '@/lib/errors'

type Section = 'company' | 'closingMode' | 'receipt' | 'currency' | 'units' | 'categories' | 'alerts' | 'language' | 'branches' | 'users'
const SECTIONS: { key: Section; icon: typeof Building }[] = [
  { key: 'company', icon: Building },
  { key: 'receipt', icon: Receipt },
  { key: 'currency', icon: Coins },
  { key: 'units', icon: Ruler },
  { key: 'categories', icon: Tags },
  { key: 'closingMode', icon: Moon },
  { key: 'alerts', icon: Bell },
  { key: 'language', icon: Languages },
  { key: 'branches', icon: Store },
  { key: 'users', icon: UserCog },
]

function Panel({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="p-6">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t border-line bg-slate-50/50 px-6 py-3.5">{footer}</div>}
    </Card>
  )
}

export default function Settings() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const settings = useData((s) => s.settings)
  const updateSettings = useData((s) => s.updateSettings)
  const units = useData((s) => s.units)
  const categories = useData((s) => s.categories)
  const products = useData((s) => s.products)
  const addUnit = useData((s) => s.addUnit)
  const updateUnit = useData((s) => s.updateUnit)
  const removeUnit = useData((s) => s.removeUnit)
  const addCategory = useData((s) => s.addCategory)
  const removeCategory = useData((s) => s.removeCategory)

  const [section, setSection] = useState<Section>('company')
  const [draft, setDraft] = useState(settings)
  const [newUnit, setNewUnit] = useState({ sw: '', en: '' })
  const [newCat, setNewCat] = useState({ sw: '', en: '' })
  const [removing, setRemoving] = useState<{ kind: 'unit' | 'cat'; id: string; name: string } | null>(null)

  const [busy, setBusy] = useState(false)
  // settings arrive from the server after the page may already be open
  useEffect(() => setDraft(settings), [settings])

  /** Runs a server action with a spinner; shows its error if it fails. Returns whether it succeeded. */
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      if (done) toast.success(done)
      return true
    } catch (e) {
      toastError(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const save = () => run(() => updateSettings(draft), t('settings.saved'))
  const saveFooter = (
    <Button icon={Save} onClick={save} loading={busy}>
      {t('common.saveChanges')}
    </Button>
  )

  return (
    <div className="space-y-6">
      <PageHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <div className="grid gap-5 lg:grid-cols-[240px_1fr]">
        <nav className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              onClick={() => (s.key === 'branches' ? navigate('/branches') : s.key === 'users' ? navigate('/users') : setSection(s.key))}
              className={cn(
                'flex shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium whitespace-nowrap transition',
                section === s.key ? 'bg-white text-navy-900 shadow-sm ring-1 ring-line' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900',
              )}
            >
              <s.icon className={cn('size-4', section === s.key ? 'text-navy-700' : 'text-slate-400')} />
              <span className="flex-1">{t(`settings.${s.key}`)}</span>
              {(s.key === 'branches' || s.key === 'users') && <ChevronRight className="hidden size-4 text-slate-300 lg:block" />}
            </button>
          ))}
        </nav>

        <div className="min-w-0">
          {section === 'company' && (
            <Panel title={t('settings.company')} subtitle={t('settings.companySub')} footer={saveFooter}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('settings.companyName')} className="sm:col-span-2">
                  <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </Field>
                <Field label={t('settings.icon')} hint={t('settings.iconHint')} className="sm:col-span-2">
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(BRAND_ICONS).map(([k, Icon]) => (
                      <button
                        key={k}
                        type="button"
                        title={t(`settings.icons.${k}`)}
                        onClick={() => setDraft({ ...draft, icon: k })}
                        className={cn(
                          'flex w-20 cursor-pointer flex-col items-center gap-1.5 rounded-xl border p-2.5 text-[11px] text-slate-600 transition',
                          draft.icon === k ? 'border-navy-700 bg-navy-50/60 font-semibold text-navy-900 ring-1 ring-navy-700' : 'border-line hover:border-slate-300',
                        )}
                      >
                        <span className="grid size-9 place-items-center rounded-lg bg-navy-900">
                          <Icon className="size-5 text-white" />
                        </span>
                        <span className="w-full truncate text-center">{t(`settings.icons.${k}`)}</span>
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label={t('settings.tin')}>
                  <Input value={draft.tin} onChange={(e) => setDraft({ ...draft, tin: e.target.value })} className="font-mono" />
                </Field>
                <Field label={t('settings.vrn')}>
                  <Input value={draft.vrn} onChange={(e) => setDraft({ ...draft, vrn: e.target.value })} className="font-mono" />
                </Field>
                <Field label={t('common.phone')}>
                  <Input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
                </Field>
                <Field label={t('common.email')}>
                  <Input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
                </Field>
                <Field label={t('common.address')} className="sm:col-span-2">
                  <Textarea value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} className="min-h-[64px]" />
                </Field>
              </div>
            </Panel>
          )}

          {section === 'receipt' && (
            <Panel title={t('settings.receipt')} subtitle={t('settings.receiptSub')} footer={saveFooter}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('settings.prefix')} hint={t('settings.receiptPreview', { example: `${draft.receiptPrefix}-KRK-01234` })}>
                  <Input value={draft.receiptPrefix} maxLength={4} onChange={(e) => setDraft({ ...draft, receiptPrefix: e.target.value.toUpperCase() })} className="font-mono" />
                </Field>
                <div />
                <Field label={t('settings.footer')} className="sm:col-span-2">
                  <Textarea value={draft.receiptFooter} onChange={(e) => setDraft({ ...draft, receiptFooter: e.target.value })} />
                </Field>
              </div>
            </Panel>
          )}

          {section === 'currency' && (
            <Panel title={t('settings.currency')} subtitle={t('settings.currencySub')}>
              <div className="flex items-center gap-4 rounded-xl border border-line p-4">
                <span className="grid size-12 place-items-center rounded-xl bg-emerald-50 text-sm font-bold text-emerald-700">TZS</span>
                <div className="flex-1">
                  <p className="font-semibold text-slate-900">{t('settings.currencyName')}</p>
                  <p className="text-[13px] text-slate-500">{t('settings.currencyFormat')}: TZS 1,250,000</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-500">{t('settings.currencyLocked')}</p>
            </Panel>
          )}

          {section === 'units' && (
            <Panel title={t('settings.units')} subtitle={t('settings.unitsSub')}>
              <ul className="divide-y divide-slate-100 rounded-xl border border-line">
                {units.map((u) => {
                  const used = products.filter((p) => p.unitId === u.id).length
                  return (
                    <li key={u.id} className="flex items-center gap-3 px-4 py-2.5">
                      <Ruler className="size-4 text-slate-400" />
                      <span className="flex-1 text-sm font-medium text-slate-800">
                        {u.name.sw} <span className="font-normal text-slate-400">/ {u.name.en}</span>
                      </span>
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600" title={t('settings.byAreaHint')}>
                        <input
                          type="checkbox"
                          className="size-4 cursor-pointer accent-navy-700"
                          checked={!!u.byArea}
                          onChange={(e) => run(() => updateUnit(u.id, { byArea: e.target.checked }), t('settings.saved'))}
                        />
                        {t('settings.byArea')}
                      </label>
                      <span className="text-xs text-slate-500">{t('settings.productsCount', { n: used })}</span>
                      <button
                        disabled={used > 0}
                        title={used ? t('settings.inUse', { n: used }) : t('common.delete')}
                        onClick={() => setRemoving({ kind: 'unit', id: u.id, name: loc(u.name) })}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  )
                })}
              </ul>
              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Input value={newUnit.sw} onChange={(e) => setNewUnit({ ...newUnit, sw: e.target.value })} placeholder={t('settings.newUnit')} />
                <Input value={newUnit.en} onChange={(e) => setNewUnit({ ...newUnit, en: e.target.value })} placeholder={t('settings.newUnitEn')} />
                <Button
                  icon={Plus}
                  disabled={!newUnit.sw.trim() || busy}
                  onClick={async () => {
                    if (await run(() => addUnit({ name: { sw: newUnit.sw.trim(), en: newUnit.en.trim() || newUnit.sw.trim() } }), t('settings.saved'))) setNewUnit({ sw: '', en: '' })
                  }}
                >
                  {t('common.add')}
                </Button>
              </div>
            </Panel>
          )}

          {section === 'categories' && (
            <Panel title={t('settings.categories')} subtitle={t('settings.categoriesSub')}>
              <ul className="grid gap-2 sm:grid-cols-2">
                {categories.map((c) => {
                  const used = products.filter((p) => p.categoryId === c.id).length
                  return (
                    <li key={c.id} className="flex items-center gap-3 rounded-xl border border-line px-3.5 py-2.5">
                      <span className="grid size-8 place-items-center rounded-lg bg-navy-50 text-navy-700">
                        <CategoryIcon icon={c.icon} className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{loc(c.name)}</p>
                        <p className="text-xs text-slate-500">{t('settings.productsCount', { n: used })}</p>
                      </div>
                      <button
                        disabled={used > 0}
                        title={used ? t('settings.inUse', { n: used }) : t('common.delete')}
                        onClick={() => setRemoving({ kind: 'cat', id: c.id, name: loc(c.name) })}
                        className="grid size-8 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </li>
                  )
                })}
              </ul>
              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <Input value={newCat.sw} onChange={(e) => setNewCat({ ...newCat, sw: e.target.value })} placeholder={t('settings.newCategory')} />
                <Input value={newCat.en} onChange={(e) => setNewCat({ ...newCat, en: e.target.value })} placeholder={t('settings.newCategoryEn')} />
                <Button
                  icon={Plus}
                  disabled={!newCat.sw.trim() || busy}
                  onClick={async () => {
                    if (await run(() => addCategory({ name: { sw: newCat.sw.trim(), en: newCat.en.trim() || newCat.sw.trim() }, icon: 'package' }), t('settings.saved'))) setNewCat({ sw: '', en: '' })
                  }}
                >
                  {t('common.add')}
                </Button>
              </div>
            </Panel>
          )}

          {section === 'closingMode' && (
            <Panel title={t('settings.closingMode')} subtitle={t('settings.closingModeSub')} footer={saveFooter}>
              <div className="grid gap-3 sm:grid-cols-2">
                {(['manual', 'auto'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraft({ ...draft, closingMode: m })}
                    className={cn(
                      'cursor-pointer rounded-xl border p-4 text-left transition',
                      draft.closingMode === m ? 'border-navy-700 bg-navy-50/60 ring-1 ring-navy-700' : 'border-line hover:border-slate-300',
                    )}
                  >
                    <p className="text-sm font-semibold text-slate-900">{t(`settings.closing_${m}`)}</p>
                    <p className="mt-1 text-[12.5px] text-slate-600">{t(`settings.closing_${m}Text`)}</p>
                  </button>
                ))}
              </div>
              <div className="mt-6 border-t border-line pt-5">
                <Toggle checked={draft.mainStoreSells} onChange={(v) => setDraft({ ...draft, mainStoreSells: v })} label={t('settings.mainStoreSells')} />
                <p className="mt-1 text-[12.5px] text-slate-500">{t('settings.mainStoreSellsHint')}</p>
              </div>
              <div className="mt-5 border-t border-line pt-5">
                <Toggle checked={draft.transferSignatures} onChange={(v) => setDraft({ ...draft, transferSignatures: v })} label={t('settings.transferSignatures')} />
                <p className="mt-1 text-[12.5px] text-slate-500">{t('settings.transferSignaturesHint')}</p>
              </div>
            </Panel>
          )}

          {section === 'alerts' && (
            <Panel title={t('settings.alerts')} subtitle={t('settings.alertsSub')} footer={saveFooter}>
              <div className="space-y-5">
                <Toggle checked={draft.lowStockAlerts} onChange={(v) => setDraft({ ...draft, lowStockAlerts: v })} label={t('settings.lowAlerts')} />
                <Toggle checked={draft.outOfStockAlerts} onChange={(v) => setDraft({ ...draft, outOfStockAlerts: v })} label={t('settings.outAlerts')} />
                <Toggle checked={draft.notifyEmail} onChange={(v) => setDraft({ ...draft, notifyEmail: v })} label={t('settings.emailAlerts')} />
                <div className="max-w-md border-t border-line pt-5">
                  <Field label={`${t('settings.threshold')}: ${draft.lowStockThresholdPct}%`} hint={t('settings.thresholdHint')}>
                    <input
                      type="range"
                      min={50}
                      max={200}
                      step={10}
                      value={draft.lowStockThresholdPct}
                      onChange={(e) => setDraft({ ...draft, lowStockThresholdPct: Number(e.target.value) })}
                      className="w-full accent-navy-800"
                    />
                  </Field>
                </div>
              </div>
            </Panel>
          )}

          {section === 'language' && (
            <Panel title={t('settings.language')} subtitle={t('settings.languageSub')}>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { code: 'sw', name: 'Kiswahili', sub: 'Tanzania' },
                  { code: 'en', name: 'English', sub: 'International' },
                ].map((l) => (
                  <button
                    key={l.code}
                    onClick={() => i18n.changeLanguage(l.code)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-xl border p-4 text-left transition',
                      i18n.language === l.code ? 'border-navy-700 bg-navy-50/60 ring-1 ring-navy-700' : 'border-line hover:border-slate-300',
                    )}
                  >
                    <span className="grid size-10 place-items-center rounded-lg bg-white text-sm font-bold text-navy-800 ring-1 ring-line">{l.code.toUpperCase()}</span>
                    <span>
                      <span className="block font-semibold text-slate-900">{l.name}</span>
                      <span className="block text-xs text-slate-500">{l.sub}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Panel>
          )}
        </div>
      </div>

      {removing && (
        <ConfirmDialog
          open
          onClose={() => setRemoving(null)}
          tone="danger"
          title={t('settings.removeTitle', { name: removing.name })}
          message={t('settings.removeText')}
          confirmLabel={t('common.delete')}
          onConfirm={async () => {
            if (removing.kind === 'unit') await removeUnit(removing.id)
            else await removeCategory(removing.id)
            toast.success(t('settings.removed', { name: removing.name }))
          }}
        />
      )}
    </div>
  )
}
