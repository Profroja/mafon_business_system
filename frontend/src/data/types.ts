// Shapes returned by the Django REST API (backend/), camelCased by djangorestframework-camel-case.

export type Role = 'admin' | 'accountant' | 'auditor' | 'branch_manager' | 'sales' | 'storekeeper'

export type NavKey =
  | 'dashboard'
  | 'pos'
  | 'sales'
  | 'dailySales'
  | 'closing'
  | 'cashflow'
  | 'inventory'
  | 'stockIn'
  | 'transfers'
  | 'expenses'
  | 'moneyTx'
  | 'debts'
  | 'ledger'
  | 'customers'
  | 'branches'
  | 'reports'
  | 'users'
  | 'settings'
  | 'workshop'
export type Lang = 'sw' | 'en'
export type Localized = { sw: string; en: string }

export interface Branch {
  id: string
  code: string
  name: string
  location: string
  region: string
  phone: string
  managerId: string | null
  /** 'main' = Stoo Kuu: receives from suppliers, supplies branches, and also sells */
  type: 'main' | 'branch'
  status: 'active' | 'inactive'
  openedAt: string
}

export interface User {
  id: string
  name: string
  username: string
  email: string
  phone: string
  role: Role
  branchId: string | null
  status: 'active' | 'blocked'
  createdAt: string
  lastLogin: string | null
  /** Custom page access; null means the role's default pages */
  permissions: NavKey[] | null
}

export interface Category {
  id: string
  name: Localized
  icon: string
}

export interface Unit {
  id: string
  name: Localized
  /** sold by measurement: width x length in metres, stock and price per m2 */
  byArea?: boolean
}

export interface Product {
  id: string
  sku: string
  name: string
  categoryId: string
  unitId: string
  buyPrice: number
  /** default selling price (0 for the storekeeper, who does not see prices) */
  sellPrice: number
  /** selling price at a branch, by branch id; missing = the default sellPrice */
  branchPrices?: Record<string, number>
  /** has a selling price at every branch; transfers wait until it does */
  priced?: boolean
  minStock: number
  description: string
  image: string | null
  /** a service (workshop job): no stock, the price is agreed per job */
  isService?: boolean
  createdAt: string
}

export interface PriceChange {
  id: string
  /** buy = buying price, sell = default selling price, branch = selling price at one branch */
  kind: 'buy' | 'sell' | 'branch'
  branchId: string | null
  oldPrice: number
  newPrice: number
  by: string | null
  at: string
  source: string
}

export interface StockLevel {
  productId: string
  branchId: string
  /** what remains in the store now */
  qty: number
  /** net quantity sold here (sales minus cancelled sales) */
  sold: number
  /** quantity sent from here to other branches */
  transferred: number
}

/** Stock columns shown in every stock table: Initial = Remaining + Sold, so it grows whenever quantity is added. */
/** Initial Stock (everything that came in) − Transferred − Sold = Remaining */
export function stockFigures(s: Pick<StockLevel, 'qty' | 'sold' | 'transferred'> | undefined) {
  const remaining = s?.qty ?? 0
  const sold = s?.sold ?? 0
  const transferred = s?.transferred ?? 0
  return { initial: remaining + sold + transferred, transferred, sold, remaining }
}

export interface Customer {
  id: string
  name: string
  phone: string
  email: string
  address: string
  branchId: string
  createdAt: string
}

export interface Supplier {
  id: string
  name: string
  phone: string
  location: string
}

export type PaymentMethod = 'cash' | 'mpesa' | 'tigopesa' | 'airtel' | 'bank' | 'credit' | 'split'

/** one part of a sale paid with more than one method */
export interface SplitPart {
  method: Exclude<PaymentMethod, 'credit' | 'split'>
  amount: number
  reference?: string
}

export interface LineItem {
  productId: string
  qty: number
  price: number
  /** sold by measurement: metres; qty = width x length (m2) */
  width?: number | null
  length?: number | null
  /** services: what the job was */
  note?: string
}

export interface Sale {
  id: string
  receiptNo: string
  date: string
  customerId: string | null
  sellerId: string
  branchId: string
  items: LineItem[]
  subtotal: number
  discount: number
  total: number
  paymentMethod: PaymentMethod
  reference: string
  /** paymentMethod 'split': the parts, adding up to the total */
  splits?: SplitPart[]
  /** credit sales wait for the accountant (credit_acc), then the General Manager (credit_gm) */
  status: 'completed' | 'draft' | 'cancelled' | 'credit_acc' | 'credit_gm' | 'rejected'
  /** photo/PDF of the payment proof taken at the point of sale */
  attachmentUrl?: string | null
  /** credit (debt) sales */
  dueDate?: string | null
  creditNote?: string
  accApprovedBy?: string | null
  accApprovedAt?: string | null
  gmApprovedBy?: string | null
  gmApprovedAt?: string | null
  rejectReason?: string
  rejectedBy?: string | null
  /** paid so far towards a credit sale */
  paid?: number
  /** when the sale (or debt) was first recorded */
  createdAt?: string
}

/** Money a customer paid towards a credit sale, on any day, and where it went */
export interface DebtPayment {
  id: string
  code: string
  saleId: string
  branchId: string
  date: string
  amount: number
  method: 'cash' | 'bank' | 'mobile'
  reference: string
  note: string
  receiptUrl: string | null
  recordedBy: string
  createdAt: string
}

export interface StockReceipt {
  id: string
  code: string
  date: string
  /** Where the goods came from: a supplier directly, or the main store */
  source: 'supplier' | 'main'
  supplierId: string | null
  branchId: string
  items: LineItem[]
  invoiceNo: string
  note: string
  receivedBy: string
}

export type TransferStatus = 'pending' | 'approved' | 'shipped' | 'received' | 'rejected'

export interface Transfer {
  id: string
  code: string
  date: string
  fromBranchId: string
  toBranchId: string
  /** receivedQty: what arrived, counted by the receiving branch (less than qty = short) */
  items: { productId: string; qty: number; receivedQty?: number | null }[]
  note: string
  receiveNote?: string
  short?: boolean
  status: TransferStatus
  requestedBy: string
  /** signature: drawn signature (PNG data URL) when transfers are signed; carrier: who took the goods out */
  history: { status: TransferStatus; at: string; by: string; signature?: string; carrier?: string; note?: string }[]
}

export type ExpenseCategory = 'rent' | 'electricity' | 'water' | 'transport' | 'salaries' | 'maintenance' | 'communication' | 'security' | 'waste' | 'marketing' | 'other'

export interface Expense {
  id: string
  code: string
  date: string
  /** What the money was for, typed by the user */
  purpose: string
  /** Old fixed type, only on records made before Purpose existed */
  category?: ExpenseCategory
  amount: number
  branchId: string
  payee: string
  note: string
  status: 'pending' | 'approved' | 'rejected'
  recordedBy: string
  hasReceipt: boolean
  receiptUrl: string | null
  /** where the money came from: 'takings' = the day's cash sales (lowers that day's cash on hand);
   *  'safe' = the cash kept in the branch safe (lowers the safe instead); 'office' = older records, counted like takings */
  paidFrom: 'takings' | 'safe' | 'office'
}

export interface StockCount {
  id: string
  date: string
  branchId: string
  countedBy: string
  note: string
  lines: { productId: string; system: number; counted: number }[]
}

/** End-of-day closing ("Funga Hesabu") for one branch and one day */
export interface DailyClosing {
  id: string
  branchId: string
  day: string // YYYY-MM-DD
  status: 'submitted' | 'verified' | 'rejected' | 'resolved'
  remarks: string
  /** Totals snapshotted by the server when the day was closed */
  total: number
  expenseTotal: number
  bank: number
  lipaNamba: number
  credit: number
  debtCash: number
  cashOnHand: number
  /** Where the day's cash went at closing: this part banked (with slip), the rest kept in the safe */
  deposited: number
  depositReference: string
  depositSlipUrl: string | null
  keptInSafe: number
  /** empty when the system closed the day */
  submittedBy: string | null
  autoClosed?: boolean
  submittedAt: string
  verifiedBy: string | null
  verifiedAt: string | null
  /** the accountant's comment when approving */
  verifyNote?: string
  /** Rejected by the accountant, with the reason and evidence; then settled by the General Manager */
  rejectReason: string
  rejectEvidenceUrl: string | null
  rejectedBy: string | null
  rejectedAt: string | null
  resolveNote: string
  resolvedBy: string | null
  resolvedAt: string | null
}

/** Cash taken out of a branch safe: banked, or used for another purpose, with its receipt */
export interface Remittance {
  id: string
  date: string
  branchId: string
  amount: number
  channel: 'bank' | 'other' | 'mobile' | 'hand'
  /** bank/account for deposits; what the money was used for otherwise */
  recipient: string
  reference: string
  note: string
  recordedBy: string
  receiptUrl: string | null
}

export interface CompanySettings {
  name: string
  tin: string
  vrn: string
  phone: string
  email: string
  address: string
  receiptPrefix: string
  receiptFooter: string
  lowStockAlerts: boolean
  outOfStockAlerts: boolean
  lowStockThresholdPct: number
  notifyEmail: boolean
  /** Funga Hesabu: manual = supervisor closes; auto = days left open close themselves at midnight */
  closingMode: 'manual' | 'auto'
  mainStoreSells: boolean
  transferSignatures: boolean
  /** logo icon key, see lib/brandIcons */
  icon: string
}

/** One change to a recorded sale or expense (edit or delete), with the reason given */
export interface EditLog {
  id: string
  kind: 'sale' | 'expense'
  recordId: string
  /** receipt number or expense code */
  code: string
  branchId: string
  action: 'edit' | 'delete'
  reason: string
  by: string
  /** the record before and after the change (after is empty for a delete) */
  before: Record<string, unknown>
  after: Record<string, unknown>
  createdAt: string
}

/** The money ledger (GET /ledger): four money accounts with running balances */
export type LedgerAccount = 'till' | 'safe' | 'bank' | 'mobile'
export interface LedgerEntry {
  id: string
  date: string
  branchId: string
  account: LedgerAccount
  kind: string
  ref: string
  amountIn: number
  amountOut: number
  balance: number
  recordId: string
  details: {
    method?: string
    reference?: string
    purpose?: string
    payee?: string
    paidFrom?: string
    reason?: string
    depositReference?: string
    recipient?: string
    day?: string
    kind?: MoneyKind
    category?: string
    note?: string
    from?: string
    to?: string
  }
}
export interface LedgerData {
  from: string | null
  to: string
  account: LedgerAccount | 'all'
  opening: number
  closing: number
  accounts: { account: LedgerAccount; opening: number; in: number; out: number; closing: number }[]
  entries: LedgerEntry[]
}

/** Company money recorded by the accountant or the General Manager (payroll, purchases, transfers…) */
export type MoneyKind = 'payment' | 'income' | 'transfer' | 'adjustment'
export type MoneyAccount = 'safe' | 'bank' | 'mobile'
export interface MoneyTransaction {
  id: string
  code: string
  date: string
  kind: MoneyKind
  category: string
  amount: number
  branchId: string
  fromAccount: MoneyAccount | ''
  toAccount: MoneyAccount | ''
  payee: string
  reference: string
  note: string
  status: 'pending' | 'approved' | 'rejected'
  recordedBy: string
  decidedBy: string | null
  decidedAt: string | null
  receiptUrl: string | null
  createdAt: string
}
