import { useMemo } from 'react'
import { setBrand, setBrandIcon } from '@/lib/brand'
import { create } from 'zustand'
import { del, get, patch, post } from '@/lib/api'
import type {
  SplitPart,
  Branch,
  Category,
  CompanySettings,
  Customer,
  DailyClosing,
  EditLog,
  Remittance,
  Expense,
  PaymentMethod,
  Product,
  Sale,
  StockCount,
  StockLevel,
  StockReceipt,
  Supplier,
  Transfer,
  TransferStatus,
  Unit,
  User,
  MoneyTransaction,
  DebtPayment,
} from '@/data/types'

const emptySettings: CompanySettings = {
  name: 'MAFON TANZANIA LIMITED',
  tin: '',
  vrn: '',
  phone: '',
  email: '',
  address: '',
  receiptPrefix: 'MAF',
  receiptFooter: '',
  lowStockAlerts: true,
  outOfStockAlerts: true,
  lowStockThresholdPct: 100,
  notifyEmail: false,
  closingMode: 'manual',
  mainStoreSells: true,
  transferSignatures: false,
  icon: 'hardware',
}

const collections = {
  branches: '/branches',
  users: '/users',
  categories: '/categories',
  units: '/units',
  products: '/products',
  stock: '/stock',
  customers: '/customers',
  suppliers: '/suppliers',
  sales: '/sales',
  receipts: '/stock-receipts',
  transfers: '/transfers',
  expenses: '/expenses',
  counts: '/stock-counts',
  closings: '/closings',
  remittances: '/remittances',
  editLogs: '/edit-logs',
  money: '/money-transactions',
  debts: '/debt-payments',
} as const
type CollectionKey = keyof typeof collections

export interface NewSale {
  branchId: string
  customerId: string | null
  items: { productId?: string; serviceName?: string; qty: number; price: number; width?: number; length?: number; note?: string }[]
  discount: number
  paymentMethod: PaymentMethod
  reference: string
  splits?: SplitPart[]
  status: 'completed' | 'draft'
  /** credit sales: pay-by date and a note (tender / LPO number) */
  dueDate?: string
  creditNote?: string
  /** photo/PDF of the payment proof as a data URL */
  attachmentFile?: string | null
}

interface DataState {
  ready: boolean
  branches: Branch[]
  users: User[]
  categories: Category[]
  units: Unit[]
  products: Product[]
  stock: StockLevel[]
  customers: Customer[]
  suppliers: Supplier[]
  sales: Sale[]
  receipts: StockReceipt[]
  transfers: Transfer[]
  expenses: Expense[]
  counts: StockCount[]
  closings: DailyClosing[]
  remittances: Remittance[]
  editLogs: EditLog[]
  money: MoneyTransaction[]
  debts: DebtPayment[]
  settings: CompanySettings

  /** Load everything this user may see. Endpoints the user has no access to load as empty lists. */
  load: () => Promise<void>
  reset: () => void
  refresh: (...keys: CollectionKey[]) => Promise<void>

  addProduct: (p: Omit<Product, 'id' | 'createdAt'>, initial?: { branchId: string; qty: number }) => Promise<Product>
  updateProduct: (id: string, patch: Partial<Product>) => Promise<Product>
  addSale: (s: NewSale) => Promise<Sale>
  setSaleStatus: (id: string, status: 'completed' | 'cancelled') => Promise<void>
  /** General Manager / Supervisor: change a recorded sale, with a reason */
  editSale: (
    id: string,
    e: {
      items: { productId: string; qty: number; price: number; width?: number; length?: number; note?: string }[]
      discount: number
      paymentMethod: PaymentMethod
      reference: string
      splits?: SplitPart[]
      customerId: string | null
      reason: string
    },
  ) => Promise<Sale>
  deleteSale: (id: string, reason: string) => Promise<void>
  editExpense: (
    id: string,
    e: { date: string; purpose: string; amount: number; payee: string; note: string; paidFrom?: 'takings' | 'safe'; receiptFile?: string | null; reason: string },
  ) => Promise<Expense>
  addReceipt: (r: Omit<StockReceipt, 'id' | 'code' | 'receivedBy'>) => Promise<StockReceipt>
  /** a transfer still waiting for approval */
  deleteTransfer: (id: string) => Promise<void>
  addTransfer: (t: Pick<Transfer, 'fromBranchId' | 'toBranchId' | 'items' | 'note'>) => Promise<Transfer>
  setTransferStatus: (
    id: string,
    status: TransferStatus,
    extra?: {
      items?: { productId: string; qty: number }[]
      prices?: { productId: string; price: number }[]
      received?: { productId: string; qty: number }[]
      note?: string
      signature?: string
      carrier?: string
    },
  ) => Promise<void>
  /** General Manager / Accountant: buying price, default selling price and the price at each branch (0 = default) */
  setPrices: (id: string, p: { buyPrice?: number; sellPrice?: number; branchPrices?: { branchId: string; price: number }[] }) => Promise<Product>
  /** several expenses saved together (all or none) */
  addExpenses: (items: Parameters<DataState['addExpense']>[0][]) => Promise<Expense[]>
  addExpense: (e: Omit<Expense, 'id' | 'code' | 'status' | 'recordedBy' | 'hasReceipt' | 'receiptUrl' | 'category'> & { receiptFile?: string | null }) => Promise<Expense>
  setExpenseStatus: (id: string, status: 'approved' | 'rejected') => Promise<void>
  addCustomer: (c: Omit<Customer, 'id' | 'createdAt'>) => Promise<Customer>
  updateCustomer: (id: string, patch: Partial<Customer>) => Promise<void>
  addSupplier: (s: Omit<Supplier, 'id'>) => Promise<Supplier>
  addBranch: (b: Omit<Branch, 'id'>) => Promise<void>
  updateBranch: (id: string, patch: Partial<Branch>) => Promise<void>
  addUser: (u: Partial<User> & { password: string }) => Promise<void>
  updateUser: (id: string, patch: Partial<User> & { password?: string }) => Promise<User>
  submitClosing: (c: { branchId: string; day: string; remarks: string; deposited?: number; depositReference?: string; depositSlipFile?: string | null }) => Promise<void>
  addRemittance: (r: Omit<Remittance, 'id' | 'recordedBy' | 'receiptUrl'> & { receiptFile: string }) => Promise<void>
  verifyClosing: (id: string, note?: string) => Promise<void>
  rejectClosing: (id: string, reason: string, evidenceFile: string | null) => Promise<void>
  resolveClosing: (id: string, note: string) => Promise<void>
  addCount: (c: { branchId: string; lines: { productId: string; counted: number }[] }) => Promise<void>
  /** Add Quantity: more of an existing product arrived at a store */
  addStock: (a: { productId: string; branchId: string; qty: number; note?: string }) => Promise<void>
  addCategory: (c: Omit<Category, 'id'>) => Promise<void>
  removeCategory: (id: string) => Promise<void>
  removeExpense: (id: string, reason: string) => Promise<void>
  addMoney: (m: Omit<MoneyTransaction, 'id' | 'code' | 'status' | 'recordedBy' | 'decidedBy' | 'decidedAt' | 'receiptUrl' | 'createdAt'> & { receiptFile?: string | null }) => Promise<MoneyTransaction>
  decideMoney: (id: string, status: 'approved' | 'rejected') => Promise<void>
  removeMoney: (id: string, reason: string) => Promise<void>
  /** credit sales: accountant then General Manager approve or reject */
  decideCredit: (id: string, decision: 'approve' | 'reject', reason?: string) => Promise<void>
  addDebtPayment: (p: { saleId: string; amount: number; method: DebtPayment['method']; date?: string; reference: string; note: string; receiptFile: string | null }) => Promise<DebtPayment>
  removeDebtPayment: (id: string, reason: string) => Promise<void>
  addUnit: (u: Omit<Unit, 'id'>) => Promise<Unit>
  updateUnit: (id: string, patch: Partial<Unit>) => Promise<void>
  removeUnit: (id: string) => Promise<void>
  updateSettings: (patch: Partial<CompanySettings>) => Promise<void>
}

const empty = {
  ready: false,
  branches: [],
  users: [],
  categories: [],
  units: [],
  products: [],
  stock: [],
  customers: [],
  suppliers: [],
  sales: [],
  receipts: [],
  transfers: [],
  expenses: [],
  counts: [],
  closings: [],
  remittances: [],
  editLogs: [],
  money: [],
  debts: [],
  settings: emptySettings,
}

const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list])

export const useData = create<DataState>((set, getState) => ({
  ...empty,

  load: async () => {
    const keys = Object.keys(collections) as CollectionKey[]
    const [settings, ...results] = await Promise.allSettled([get<CompanySettings>('/settings'), ...keys.map((k) => get<unknown[]>(collections[k]))])
    const next: Partial<DataState> = { ready: true, settings: settings.status === 'fulfilled' ? settings.value : emptySettings }
    if (settings.status === 'fulfilled') {
      setBrand(settings.value.name)
      setBrandIcon(settings.value.icon)
    }
    keys.forEach((k, i) => {
      const r = results[i]
      ;(next as Record<string, unknown>)[k] = r.status === 'fulfilled' ? r.value : []
    })
    set(next)
  },
  reset: () => set(empty),
  refresh: async (...keys) => {
    const results = await Promise.allSettled(keys.map((k) => get<unknown[]>(collections[k])))
    const next: Record<string, unknown> = {}
    keys.forEach((k, i) => {
      const r = results[i]
      if (r.status === 'fulfilled') next[k] = r.value
    })
    set(next as Partial<DataState>)
  },

  addProduct: async (p, initial) => {
    const product = await post<Product>('/products', { ...p, initialStock: initial ?? null })
    set((s) => ({ products: upsert(s.products, product) }))
    if (initial) await getState().refresh('stock')
    return product
  },
  updateProduct: async (id, data) => {
    const product = await patch<Product>(`/products/${id}`, data)
    set((s) => ({ products: upsert(s.products, product) }))
    return product
  },

  addSale: async (sale) => {
    const full = await post<Sale>('/sales', sale)
    set((s) => ({ sales: upsert(s.sales, full) }))
    if (full.status === 'completed') await getState().refresh('stock')
    return full
  },
  setSaleStatus: async (id, status) => {
    const sale = await post<Sale>(`/sales/${id}/status`, { status })
    set((s) => ({ sales: upsert(s.sales, sale) }))
    await getState().refresh('stock')
  },
  editSale: async (id, e) => {
    const sale = await post<Sale>(`/sales/${id}/edit`, e)
    set((s) => ({ sales: upsert(s.sales, sale) }))
    await getState().refresh('stock', 'closings', 'editLogs')
    return sale
  },
  deleteSale: async (id, reason) => {
    const sale = await post<Sale>(`/sales/${id}/delete`, { reason })
    set((s) => ({ sales: upsert(s.sales, sale) }))
    await getState().refresh('stock', 'closings', 'editLogs')
  },
  editExpense: async (id, e) => {
    const full = await post<Expense>(`/expenses/${id}/edit`, e)
    set((s) => ({ expenses: upsert(s.expenses, full) }))
    await getState().refresh('closings', 'editLogs')
    return full
  },

  addReceipt: async (r) => {
    const full = await post<StockReceipt>('/stock-receipts', r)
    set((s) => ({ receipts: upsert(s.receipts, full) }))
    await getState().refresh('stock')
    return full
  },
  addTransfer: async (t) => {
    const full = await post<Transfer>('/transfers', t)
    set((s) => ({ transfers: upsert(s.transfers, full) }))
    if (full.status === 'shipped') await getState().refresh('stock') // the General Manager's transfer leaves at once
    return full
  },
  setPrices: async (id, p) => {
    const product = await post<Product>(`/products/${id}/prices`, p)
    set((s) => ({ products: upsert(s.products, product) }))
    return product
  },
  deleteTransfer: async (id) => {
    await del(`/transfers/${id}`)
    set((s) => ({ transfers: s.transfers.filter((x) => x.id !== id) }))
  },
  setTransferStatus: async (id, status, extra) => {
    const tr = await post<Transfer>(`/transfers/${id}/status`, { status, ...extra })
    set((s) => ({ transfers: upsert(s.transfers, tr) }))
    if (status === 'shipped' || status === 'received') await getState().refresh('stock')
  },

  addExpense: async (e) => {
    const full = await post<Expense>('/expenses', e)
    set((s) => ({ expenses: upsert(s.expenses, full) }))
    return full
  },
  addExpenses: async (items) => {
    const list = await post<Expense[]>('/expenses/batch', { items })
    set((s) => ({ expenses: list.reduce((a, e) => upsert(a, e), s.expenses) }))
    return list
  },
  setExpenseStatus: async (id, status) => {
    const e = await post<Expense>(`/expenses/${id}/status`, { status })
    set((s) => ({ expenses: upsert(s.expenses, e) }))
  },

  addCustomer: async (c) => {
    const full = await post<Customer>('/customers', c)
    set((s) => ({ customers: upsert(s.customers, full) }))
    return full
  },
  updateCustomer: async (id, data) => {
    const full = await patch<Customer>(`/customers/${id}`, data)
    set((s) => ({ customers: upsert(s.customers, full) }))
  },
  addSupplier: async (sup) => {
    const full = await post<Supplier>('/suppliers', sup)
    set((s) => ({ suppliers: upsert(s.suppliers, full).sort((a, b) => a.name.localeCompare(b.name)) }))
    return full
  },

  addBranch: async (b) => {
    await post<Branch>('/branches', b)
    await getState().refresh('branches')
  },
  updateBranch: async (id, data) => {
    await patch<Branch>(`/branches/${id}`, data)
    await getState().refresh('branches')
  },

  addUser: async (u) => {
    const full = await post<User>('/users', u)
    set((s) => ({ users: upsert(s.users, full) }))
  },
  updateUser: async (id, data) => {
    const full = await patch<User>(`/users/${id}`, data)
    set((s) => ({ users: upsert(s.users, full) }))
    return full
  },

  submitClosing: async (c) => {
    const full = await post<DailyClosing>('/closings', c)
    set((s) => ({ closings: upsert(s.closings, full) }))
  },
  addRemittance: async (r) => {
    const full = await post<Remittance>('/remittances', r)
    set((s) => ({ remittances: upsert(s.remittances, full) }))
  },
  rejectClosing: async (id, reason, evidenceFile) => {
    const full = await post<DailyClosing>(`/closings/${id}/reject`, { reason, evidenceFile })
    set((s) => ({ closings: upsert(s.closings, full) }))
  },
  resolveClosing: async (id, note) => {
    const full = await post<DailyClosing>(`/closings/${id}/resolve`, { note })
    set((s) => ({ closings: upsert(s.closings, full) }))
  },
  verifyClosing: async (id, note) => {
    const full = await post<DailyClosing>(`/closings/${id}/verify`, { note: note ?? '' })
    set((s) => ({ closings: upsert(s.closings, full) }))
  },
  addCount: async (c) => {
    const full = await post<StockCount>('/stock-counts', c)
    set((s) => ({ counts: upsert(s.counts, full) }))
    await getState().refresh('stock')
  },

  addStock: async (a) => {
    const level = await post<StockLevel>('/stock/add', a)
    set((s) => ({
      stock: s.stock.some((x) => x.productId === level.productId && x.branchId === level.branchId)
        ? s.stock.map((x) => (x.productId === level.productId && x.branchId === level.branchId ? level : x))
        : [...s.stock, level],
    }))
  },

  addCategory: async (c) => {
    const full = await post<Category>('/categories', c)
    set((s) => ({ categories: upsert(s.categories, full) }))
  },
  addMoney: async (m) => {
    const full = await post<MoneyTransaction>('/money-transactions', m)
    set((s) => ({ money: upsert(s.money, full) }))
    return full
  },
  decideMoney: async (id, status) => {
    const full = await post<MoneyTransaction>(`/money-transactions/${id}/status`, { status })
    set((s) => ({ money: upsert(s.money, full) }))
  },
  removeMoney: async (id, reason) => {
    await post(`/money-transactions/${id}/delete`, { reason })
    set((s) => ({ money: s.money.filter((m) => m.id !== id) }))
    await getState().refresh('editLogs')
  },
  decideCredit: async (id, decision, reason) => {
    const sale = await post<Sale>(`/sales/${id}/credit`, { decision, reason })
    set((s) => ({ sales: upsert(s.sales, sale) }))
    if (sale.status === 'completed') await getState().refresh('stock')
  },
  addDebtPayment: async (p) => {
    const full = await post<DebtPayment>('/debt-payments', p)
    set((s) => ({ debts: upsert(s.debts, full) }))
    await getState().refresh('sales', 'closings')
    return full
  },
  removeDebtPayment: async (id, reason) => {
    await post(`/debt-payments/${id}/delete`, { reason })
    set((s) => ({ debts: s.debts.filter((d) => d.id !== id) }))
    await getState().refresh('sales', 'closings', 'editLogs')
  },
  removeExpense: async (id, reason) => {
    await post(`/expenses/${id}/delete`, { reason })
    set((s) => ({ expenses: s.expenses.filter((e) => e.id !== id) }))
    await getState().refresh('closings', 'editLogs')
  },

  removeCategory: async (id) => {
    await del(`/categories/${id}`)
    set((s) => ({ categories: s.categories.filter((c) => c.id !== id) }))
  },
  addUnit: async (u) => {
    const full = await post<Unit>('/units', u)
    set((s) => ({ units: upsert(s.units, full) }))
    return full
  },
  updateUnit: async (id, p) => {
    const full = await patch<Unit>(`/units/${id}`, p)
    set((s) => ({ units: upsert(s.units, full) }))
  },
  removeUnit: async (id) => {
    await del(`/units/${id}`)
    set((s) => ({ units: s.units.filter((u) => u.id !== id) }))
  },
  updateSettings: async (data) => {
    const settings = await patch<CompanySettings>('/settings', data)
    set({ settings })
    setBrand(settings.name)
    setBrandIcon(settings.icon)
  },
}))

/** Reorder level of a product (the same for every branch). */
export const branchMin = (p: Product, _branchId?: string) => p.minStock

/** A workshop job: every line is a service (recorded on the Workshop page, not the POS). */
export const isWorkshopSale = (s: Sale, products: Product[]) => s.items.length > 0 && s.items.every((i) => products.find((p) => p.id === i.productId)?.isService)

/** Sales of goods only: workshop jobs live on their own page */
export function useGoodsSales() {
  const sales = useData((s) => s.sales)
  const products = useData((s) => s.products)
  return useMemo(() => sales.filter((s) => !isWorkshopSale(s, products)), [sales, products])
}
