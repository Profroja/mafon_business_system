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
    # Only approved expenses count; pending ones wait for the manager's decision
    expense_total = sum(
        Expense.objects.filter(
            branch=branch, date__date=day, status=Expense.Status.APPROVED
        ).values_list('amount', flat=True)
    )
    return {
        'total': total,
        'expense_total': expense_total,
        'bank': bank,
        'lipa_namba': lipa,
        'cash_on_hand': total - expense_total - bank - lipa,
    }


def safe_balance(branch, exclude_remittance=None) -> int:
    """Cash in the branch safe: what closed days put in (cash on hand not banked) minus what was taken out since."""
    from django.db.models import F, Sum

    from .models import Remittance

    kept = DailyClosing.objects.filter(branch=branch).aggregate(v=Sum(F('cash_on_hand') - F('deposited')))['v'] or 0
    out = Remittance.objects.filter(branch=branch)
    if exclude_remittance is not None:
        out = out.exclude(pk=exclude_remittance)
    return kept - (out.aggregate(v=Sum('amount'))['v'] or 0)
