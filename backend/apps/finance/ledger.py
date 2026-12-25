"""
The money ledger: every shilling that moved, in order, with running balances.

Built from the records themselves (sales, expenses, closings, cash taken out of the safe and the change log),
so it can never disagree with the rest of the system. Four money accounts per branch:

- till    Taslimu Dukani: cash taken at the counter that the day has not yet closed
- safe    Sefu: cash kept in the branch safe at closing
- bank    Benki: bank sales and cash banked at closing (one company account; entries keep their branch)
- mobile  Lipa Namba: M-Pesa, Tigo Pesa and Airtel Money sales (one company account)

Company money recorded by the accountant or General Manager (payroll, purchases, money in, transfers,
corrections) moves money between these accounts once approved.

Every entry moves money into (amount_in) or out of (amount_out) one account. A closing is a transfer:
the day's cash leaves the till and lands in the safe and/or the bank. Deleted sales and expenses keep
their original entry and get a reversing entry on the day they were deleted, so nothing disappears.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, time

from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.access import can_view, company_wide
from apps.common.models import EditLog
from apps.sales.models import Sale

from .models import DailyClosing, Expense, MoneyTransaction, Remittance

ACCOUNTS = ['till', 'safe', 'bank', 'mobile']
MOBILE = {Sale.Payment.MPESA, Sale.Payment.TIGOPESA, Sale.Payment.AIRTEL}


def account_for_payment(method: str) -> str:
    if method == Sale.Payment.BANK:
        return 'bank'
    if method in MOBILE:
        return 'mobile'
    return 'till'


@dataclass
class Entry:
    at: datetime
    branch_id: str
    account: str
    kind: str
    ref: str
    amount: int  # + into the account, − out of it
    record_id: str = ''
    details: dict = field(default_factory=dict)
    order: int = 0  # ties at the same moment: money in before transfers out

    def as_dict(self, balance: int) -> dict:
        return {
            'id': f'{self.kind}:{self.record_id}:{self.account}',
            'date': self.at.isoformat(),
            'branch_id': self.branch_id,
            'account': self.account,
            'kind': self.kind,
            'ref': self.ref,
            'amount_in': self.amount if self.amount > 0 else 0,
            'amount_out': -self.amount if self.amount < 0 else 0,
            'balance': balance,
            'record_id': self.record_id,
            'details': self.details,
        }


def _day_end(d: date) -> datetime:
    """Closings settle the day: they sit after the day's last sale and expense."""
    return timezone.make_aware(datetime.combine(d, time(23, 59, 59)))


def _signed(entries: list, e: Entry):
    if e.amount:
        entries.append(e)


def build_entries(branch_ids: list[str] | None, until: datetime) -> list[Entry]:
    """Every entry up to `until`, oldest first. branch_ids=None means every branch."""
    def scoped(qs, f='branch_id__in'):
        return qs if branch_ids is None else qs.filter(**{f: branch_ids})

    out: list[Entry] = []

    # Sales: money in on the account it was paid to. Deleted sales: reversed on the day they were deleted.
    deleted_sales = set(EditLog.objects.filter(kind='sale', action='delete').values_list('record_id', flat=True))
    for s in scoped(Sale.objects.filter(date__lte=until, status__in=[Sale.Status.COMPLETED, Sale.Status.CANCELLED]).order_by('date', 'created_at')):
        if s.status == Sale.Status.CANCELLED and s.pk not in deleted_sales:
            continue  # a draft that was dropped: no money ever moved
        if s.payment_method == Sale.Payment.CREDIT:
            continue  # sold on debt: money comes in later, as debt payments
        for method, amount, ref in s.parts():  # a split sale lands on each account it was paid to
            acc = account_for_payment(method)
            det = {'method': method, 'reference': ref}
            _signed(out, Entry(s.date, str(s.branch_id), acc, 'sale', s.receipt_no, amount, str(s.pk), det))
            if s.status == Sale.Status.CANCELLED and s.cancelled_at and s.cancelled_at <= until:
                _signed(out, Entry(s.cancelled_at, str(s.branch_id), acc, 'sale_void', s.receipt_no, -amount, str(s.pk), det))

    # Approved expenses: money out of the till (day's cash) or the safe
    for e in scoped(Expense.objects.filter(date__lte=until, status=Expense.Status.APPROVED).order_by('date', 'created_at')):
        acc = 'safe' if e.paid_from == Expense.PaidFrom.SAFE else 'till'
        _signed(out, Entry(e.date, str(e.branch_id), acc, 'expense', e.code, -e.amount, str(e.pk), {'purpose': e.purpose, 'payee': e.payee, 'paid_from': e.paid_from}))

    # Deleted expenses are gone from the table: their change-log copy keeps the original entry and its reversal
    for log in scoped(EditLog.objects.filter(kind='expense', action='delete', created_at__lte=until)):
        b = log.before or {}
        if b.get('status') != Expense.Status.APPROVED:
            continue
        acc = 'safe' if b.get('paid_from') == Expense.PaidFrom.SAFE else 'till'
        amount = int(b.get('amount') or 0)
        det = {'purpose': b.get('purpose', ''), 'payee': b.get('payee', ''), 'paid_from': b.get('paid_from', 'takings'), 'reason': log.reason}
        try:
            at = datetime.fromisoformat(b['date'])
        except (KeyError, TypeError, ValueError):
            at = log.created_at
        if at <= until:
            _signed(out, Entry(at, str(log.branch_id), acc, 'expense', log.code, -amount, str(log.record_id), det))
        _signed(out, Entry(log.created_at, str(log.branch_id), acc, 'expense_void', log.code, amount, str(log.record_id), det))

    # Closings: the day's cash on hand leaves the till; what was banked goes to the bank, the rest to the safe
    for c in scoped(DailyClosing.objects.filter(day__lte=timezone.localtime(until).date())):
        at = _day_end(c.day)
        if at > until:
            continue
        ref = c.day.strftime('%d/%m/%Y')
        det = {'day': c.day.isoformat(), 'deposit_reference': c.deposit_reference, 'closing_id': str(c.pk), 'status': c.status}
        _signed(out, Entry(at, str(c.branch_id), 'till', 'closing_till', ref, -c.cash_on_hand, str(c.pk), det, order=1))
        _signed(out, Entry(at, str(c.branch_id), 'bank', 'closing_bank', ref, c.deposited, str(c.pk), det, order=2))
        _signed(out, Entry(at, str(c.branch_id), 'safe', 'closing_safe', ref, c.kept_in_safe, str(c.pk), det, order=2))

    # Cash taken out of the safe (older records, before expenses could be paid from the safe)
    for r in scoped(Remittance.objects.filter(date__lte=until)):
        _signed(out, Entry(r.date, str(r.branch_id), 'safe', 'safe_out', r.reference or '—', -r.amount, str(r.pk), {'channel': r.channel, 'recipient': r.recipient, 'note': r.note}))

    # Company money recorded by the accountant / General Manager: out of one account, into another
    def money(t_at, branch_id, code, record_id, src, dst, amount, det, void=False):
        sign = -1 if void else 1
        kind = det['kind']
        if src:
            _signed(out, Entry(t_at, branch_id, src, f'money_{kind}' + ('_void' if void else ''), code, -amount * sign, record_id, det))
        if dst:
            _signed(out, Entry(t_at, branch_id, dst, f'money_{kind}' + ('_void' if void else ''), code, amount * sign, record_id, det))

    for t in scoped(MoneyTransaction.objects.filter(date__lte=until, status=MoneyTransaction.Status.APPROVED).order_by('date', 'created_at')):
        det = {'kind': t.kind, 'category': t.category, 'payee': t.payee, 'note': t.note, 'reference': t.reference, 'from': t.from_account, 'to': t.to_account}
        money(t.date, str(t.branch_id), t.code, str(t.pk), t.from_account, t.to_account, t.amount, det)
    for log in scoped(EditLog.objects.filter(kind='money', action='delete', created_at__lte=until)):
        b = log.before or {}
        if b.get('status') != MoneyTransaction.Status.APPROVED:
            continue
        det = {'kind': b.get('kind', ''), 'category': b.get('category', ''), 'payee': b.get('payee', ''), 'note': b.get('note', ''), 'reference': b.get('reference', ''), 'from': b.get('from_account', ''), 'to': b.get('to_account', ''), 'reason': log.reason}
        amount = int(b.get('amount') or 0)
        try:
            at = datetime.fromisoformat(b['date'])
        except (KeyError, TypeError, ValueError):
            at = log.created_at
        if at <= until:
            money(at, str(log.branch_id), log.code, str(log.record_id), b.get('from_account', ''), b.get('to_account', ''), amount, det)
        money(log.created_at, str(log.branch_id), log.code, str(log.record_id), b.get('from_account', ''), b.get('to_account', ''), amount, det, void=True)

    # Debt payments: cash at the shop joins the till; bank and Lipa Namba payments go to those accounts
    from apps.sales.models import DebtPayment

    dacc = {'cash': 'till', 'bank': 'bank', 'mobile': 'mobile'}
    for d in scoped(DebtPayment.objects.filter(date__lte=until).select_related('sale', 'sale__customer').order_by('date', 'created_at')):
        det = {'receipt': d.sale.receipt_no, 'customer': d.sale.customer.name if d.sale.customer else '', 'method': d.method, 'reference': d.reference, 'note': d.note}
        _signed(out, Entry(d.date, str(d.branch_id), dacc[d.method], 'debt_payment', d.code, d.amount, str(d.pk), det))
    for log in scoped(EditLog.objects.filter(kind='debt', action='delete', created_at__lte=until)):
        b = log.before or {}
        det = {'receipt': b.get('receipt', ''), 'customer': b.get('customer', ''), 'method': b.get('method', 'cash'), 'reference': b.get('reference', ''), 'note': b.get('note', ''), 'reason': log.reason}
        amount = int(b.get('amount') or 0)
        try:
            at = datetime.fromisoformat(b['date'])
        except (KeyError, TypeError, ValueError):
            at = log.created_at
        acc = dacc.get(b.get('method'), 'till')
        if at <= until:
            _signed(out, Entry(at, str(log.branch_id), acc, 'debt_payment', log.code, amount, str(log.record_id), det))
        _signed(out, Entry(log.created_at, str(log.branch_id), acc, 'debt_payment_void', log.code, -amount, str(log.record_id), det))

    out.sort(key=lambda e: (e.at, e.order))  # stable: same-moment entries keep the order they were recorded in
    return out


def _parse_day(value: str | None, name: str) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ValidationError({name: 'Use YYYY-MM-DD.'})


def ledger(branch_ids: list[str] | None, start: date | None, end: date | None, account: str | None) -> dict:
    """Opening balances, the period's entries with a running balance, and each account's totals."""
    today = timezone.localdate()
    end = min(end or today, today)
    until = _day_end(end)
    since = timezone.make_aware(datetime.combine(start, time.min)) if start else None
    entries = build_entries(branch_ids, until)

    opening = {a: 0 for a in ACCOUNTS}
    moves = {a: {'in': 0, 'out': 0} for a in ACCOUNTS}
    shown = []
    for e in entries:
        if since and e.at < since:
            opening[e.account] += e.amount
            continue
        moves[e.account]['in' if e.amount > 0 else 'out'] += abs(e.amount)
        shown.append(e)

    pick = [account] if account in ACCOUNTS else ACCOUNTS
    balance = sum(opening[a] for a in pick)
    opening_selected = balance
    rows = []
    for e in shown:
        if e.account not in pick:
            continue
        balance += e.amount
        rows.append(e.as_dict(balance))

    return {
        'from': start.isoformat() if start else None,
        'to': end.isoformat(),
        'account': account if account in ACCOUNTS else 'all',
        'opening': opening_selected,
        'closing': balance,
        'accounts': [
            {'account': a, 'opening': opening[a], 'in': moves[a]['in'], 'out': moves[a]['out'], 'closing': opening[a] + moves[a]['in'] - moves[a]['out']}
            for a in ACCOUNTS
        ],
        'entries': rows,
    }


class LedgerView(APIView):
    """GET /api/ledger?from=YYYY-MM-DD&to=YYYY-MM-DD&branch=<id>&account=till|safe|bank|mobile"""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        if not can_view(user, 'ledger'):
            raise PermissionDenied('You cannot open the ledger.')
        q = request.query_params
        start, end = _parse_day(q.get('from'), 'from'), _parse_day(q.get('to'), 'to')
        if start and end and start > end:
            start, end = end, start
        if company_wide(user):
            branch_ids = [q['branch']] if q.get('branch') else None
        else:
            if not user.branch_id:
                raise PermissionDenied('You are not assigned to a branch.')
            branch_ids = [str(user.branch_id)]
        return Response(ledger(branch_ids, start, end, q.get('account')))
