from datetime import date

from django.utils import timezone

from apps.common.errors import BusinessError

from .models import DailyClosing, Expense

LIPA_NAMBA = ('mpesa', 'tigopesa', 'airtel')


def assert_day_open(branch, day: date):
    """Once a branch has closed a day ("Funga Hesabu"), its sales and expenses for that day are locked."""
    if DailyClosing.objects.filter(branch=branch, day=day).exists():
        raise BusinessError(
            f'The books for {branch.name} on {day.isoformat()} are already closed.',
            code='day_closed',
            params={'branch': branch.name, 'day': day.isoformat()},
        )


def assert_no_pending_expenses(branch, day: date):
    """A day cannot be closed while it still has expenses waiting for approval."""
    n = Expense.objects.filter(branch=branch, date__date=day, status=Expense.Status.PENDING).count()
    if n:
        raise BusinessError(
            f'{n} expense(s) for this day are still waiting for approval. Approve or reject them first.',
            code='pending_expenses',
            params={'n': n},
        )


def day_money(branch, day: date) -> dict:
    """Total − expenses paid from takings − bank − Lipa Namba = cash on hand (same formula as the paper books)."""
    from apps.sales.models import Sale

    # __date lookups use the active time zone (Africa/Dar_es_Salaam), so "day" is the local calendar day
    from apps.sales.models import DebtPayment

    sales = Sale.objects.filter(branch=branch, status=Sale.Status.COMPLETED, date__date=day)
    total = bank = lipa = credit = 0
    for s in sales.only('total', 'payment_method', 'splits', 'reference'):
        total += s.total
        for method, amount, _ in s.parts():  # a split sale counts each part under its own method
            if method == 'bank':
                bank += amount
            elif method in LIPA_NAMBA:
                lipa += amount
            elif method == Sale.Payment.CREDIT:
                credit += amount  # sold on debt: no money came in today
    # Debt paid in cash at the shop today joins the day's cash
    debt_cash = sum(DebtPayment.objects.filter(branch=branch, date__date=day, method=DebtPayment.Method.CASH).values_list('amount', flat=True))
    # Only approved expenses paid out of the day's cash count; pending ones wait for the manager's decision,
    # and expenses paid from the safe lower the safe instead
    expense_total = sum(
        Expense.objects.filter(
            branch=branch, date__date=day, status=Expense.Status.APPROVED
        ).exclude(paid_from=Expense.PaidFrom.SAFE).values_list('amount', flat=True)
    )
    return {
        'total': total,
        'expense_total': expense_total,
        'bank': bank,
        'lipa_namba': lipa,
        'credit': credit,
        'debt_cash': debt_cash,
        'cash_on_hand': total - credit - expense_total - bank - lipa + debt_cash,
    }


def safe_balance(branch, exclude_remittance=None, exclude_expense=None) -> int:
    """Cash in the branch safe: what closed days put in (cash on hand not banked) minus what was taken out since
    (older cash-out records, and approved expenses paid from the safe)."""
    from django.db.models import F, Sum

    from .models import Remittance

    kept = DailyClosing.objects.filter(branch=branch).aggregate(v=Sum(F('cash_on_hand') - F('deposited')))['v'] or 0
    out = Remittance.objects.filter(branch=branch)
    if exclude_remittance is not None:
        out = out.exclude(pk=exclude_remittance)
    spent = Expense.objects.filter(branch=branch, status=Expense.Status.APPROVED, paid_from=Expense.PaidFrom.SAFE)
    if exclude_expense is not None:
        spent = spent.exclude(pk=exclude_expense)
    from .models import MoneyTransaction

    tx = MoneyTransaction.objects.filter(branch=branch, status=MoneyTransaction.Status.APPROVED)
    tx_in = tx.filter(to_account='safe').aggregate(v=Sum('amount'))['v'] or 0
    tx_out = tx.filter(from_account='safe').aggregate(v=Sum('amount'))['v'] or 0
    return kept - (out.aggregate(v=Sum('amount'))['v'] or 0) - (spent.aggregate(v=Sum('amount'))['v'] or 0) + tx_in - tx_out


def account_balance(account: str, branch=None) -> int:
    """What an account holds right now: the branch safe, or the company bank / Lipa Namba (all branches)."""
    if account == 'safe':
        return safe_balance(branch)
    from .ledger import build_entries

    return sum(e.amount for e in build_entries(None, timezone.now()) if e.account == account)


def assert_account_covers(account: str, amount: int, branch=None):
    """Money cannot leave an account that does not hold it."""
    have = account_balance(account, branch)
    if amount > have:
        raise BusinessError(
            f'Not enough money in the account: {have:,} TZS available.',
            code='account_short',
            params={'account': account, 'available': have, 'branch': branch.name if branch and account == 'safe' else ''},
        )


def assert_safe_covers(branch, amount, exclude_expense=None):
    """An expense paid from the safe cannot be more than the cash in it."""
    have = safe_balance(branch, exclude_expense=exclude_expense)
    if amount > have:
        raise BusinessError(
            f'The safe at {branch.name} has only {have:,} TZS.',
            code='safe_short',
            params={'branch': branch.name, 'available': have},
        )


def refresh_closing(branch, day: date):
    """A sale or expense of a closed day was edited or deleted: bring that day's closing figures up to date."""
    closing = DailyClosing.objects.filter(branch=branch, day=day).first()
    if closing is None:
        return
    m = day_money(branch, day)
    for k, v in m.items():
        setattr(closing, k, v)
    closing.save(update_fields=[*m.keys(), 'updated_at'])
