from datetime import date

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
    sales = Sale.objects.filter(branch=branch, status=Sale.Status.COMPLETED, date__date=day)
    total = bank = lipa = 0
    for s in sales.only('total', 'payment_method'):
        total += s.total
        if s.payment_method == 'bank':
            bank += s.total
        elif s.payment_method in LIPA_NAMBA:
            lipa += s.total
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
        'cash_on_hand': total - expense_total - bank - lipa,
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
    return kept - (out.aggregate(v=Sum('amount'))['v'] or 0) - (spent.aggregate(v=Sum('amount'))['v'] or 0)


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
