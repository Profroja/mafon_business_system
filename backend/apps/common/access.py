"""
Who may see and change what. Mirrors frontend/src/store/session.ts so the UI and the API agree.

- Pages: each role has default pages; an admin may give a user a custom list (User.permissions).
- Company-wide roles (admin, accountant, auditor) see every branch; everyone else only their own branch.
- Auditor (Mkaguzi) is read-only everywhere. Accountant (Mhasibu) writes only on finance pages.
- General Manager oversees: no POS sales and no closing the day. The accountant reviews closings.
"""

ALL_PAGES = [
    'dashboard', 'pos', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'stockIn', 'transfers',
    'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'branches', 'reports', 'users', 'settings', 'workshop',
]
FINANCE_PAGES = {'closing', 'cashflow', 'expenses', 'moneyTx', 'debts'}
ADMIN_ONLY_PAGES = {'users', 'settings'}

_FINANCE_VIEW = ['dashboard', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'stockIn', 'transfers', 'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'branches', 'reports', 'workshop']

# The General Manager oversees: every page except the POS
ADMIN_PAGES = [p for p in ALL_PAGES if p != 'pos']

ROLE_PAGES = {
    'admin': ADMIN_PAGES,
    'accountant': _FINANCE_VIEW,
    'auditor': _FINANCE_VIEW,
    'branch_manager': ['dashboard', 'pos', 'sales', 'dailySales', 'closing', 'cashflow', 'inventory', 'stockIn', 'transfers', 'expenses', 'moneyTx', 'debts', 'ledger', 'customers', 'reports', 'workshop'],
    'sales': ['dashboard', 'pos', 'sales', 'closing', 'inventory', 'expenses', 'debts', 'customers', 'workshop'],
    'storekeeper': ['dashboard', 'inventory', 'stockIn', 'transfers'],
}

COMPANY_WIDE = {'admin', 'accountant', 'auditor'}


def company_wide(user) -> bool:
    return getattr(user, 'role', None) in COMPANY_WIDE


def pages_for(user) -> list[str]:
    if not user or not user.is_authenticated:
        return []
    if user.role == 'admin':
        return ADMIN_PAGES
    pages = user.permissions if user.permissions is not None else ROLE_PAGES.get(user.role, [])
    # Users/Settings stay admin-only even with custom permissions
    return [p for p in pages if p not in ADMIN_ONLY_PAGES]


def can_view(user, *pages: str) -> bool:
    allowed = pages_for(user)
    return any(p in allowed for p in pages)


def can_write(user, page: str) -> bool:
    """May this user create/change records on the given page?"""
    if not can_view(user, page):
        return False
    if user.role == 'auditor':
        return False
    if user.role == 'accountant':
        return page in FINANCE_PAGES
    return True


def granted(user, page: str) -> bool:
    """The General Manager gave this user the page in their own permission list: then they may do that
    page's work (stock, transfers, closing the day...) whatever their role."""
    return getattr(user, 'permissions', None) is not None and page in user.permissions and can_write(user, page)


def can_approve(user) -> bool:
    return user.role in ('admin', 'branch_manager', 'accountant')


def can_verify_closing(user, closing=None) -> bool:
    """The accountant reviews and confirms a branch's daily closing.
    A day the system closed at midnight goes straight to the General Manager instead."""
    if closing is not None and closing.auto_closed:
        return user.role == 'admin'
    return user.role == 'accountant'


def can_submit_closing(user) -> bool:
    return (user.role in ('branch_manager', 'sales') and can_view(user, 'closing')) or granted(user, 'closing')


def can_manage_products(user) -> bool:
    return (user.role in ('admin', 'storekeeper', 'branch_manager') and can_write(user, 'inventory')) or granted(user, 'inventory')


def sees_costs(user) -> bool:
    """Buying prices: General Manager, Accountant and Auditor only."""
    return user.role in ('admin', 'accountant', 'auditor')


def sees_sell_prices(user) -> bool:
    """The storekeeper handles goods, not prices."""
    return user.role != 'storekeeper'


def sets_prices(user) -> bool:
    """Only the General Manager and the Accountant set buying and selling prices."""
    return user.role in ('admin', 'accountant')


def scope_branch(user):
    """None means all branches; otherwise the only branch id this user may touch."""
    return None if company_wide(user) else user.branch_id


def can_edit_records(user) -> bool:
    """The General Manager (any branch) and Supervisors (own branch, by the queryset scope) may edit or delete
    recorded sales and expenses at any time, without approval, giving a reason that is kept in the change log."""
    return getattr(user, 'role', None) in ('admin', 'branch_manager')
