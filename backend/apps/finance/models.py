from django.conf import settings
from django.db import models

from apps.common.models import BaseModel

User = settings.AUTH_USER_MODEL


class Expense(BaseModel):
    class Category(models.TextChoices):
        RENT = 'rent'
        ELECTRICITY = 'electricity'
        WATER = 'water'
        TRANSPORT = 'transport'
        SALARIES = 'salaries'
        MAINTENANCE = 'maintenance'
        COMMUNICATION = 'communication'
        SECURITY = 'security'
        WASTE = 'waste'
        MARKETING = 'marketing'
        OTHER = 'other'

    class Status(models.TextChoices):
        PENDING = 'pending'
        APPROVED = 'approved'
        REJECTED = 'rejected'

    class PaidFrom(models.TextChoices):
        TAKINGS = 'takings'  # out of the day's cash sales: lowers that day's cash on hand
        SAFE = 'safe'  # out of the cash kept in the branch safe: lowers the safe, not the day's cash
        OFFICE = 'office'  # older records only (counted like takings)

    code = models.CharField(max_length=20, unique=True)
    date = models.DateTimeField()
    # What the money was for, typed by the user (e.g. "Fuel for delivery to Mbezi")
    purpose = models.CharField(max_length=160, default='')
    # Old fixed list, kept for records made before Purpose existed
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.OTHER, blank=True)
    amount = models.PositiveBigIntegerField()
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='expenses')
    payee = models.CharField(max_length=120, blank=True)
    note = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    paid_from = models.CharField(max_length=10, choices=PaidFrom.choices, default=PaidFrom.TAKINGS)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    decided_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)
    receipt = models.FileField(upload_to='expense-receipts/', blank=True, null=True)

    class Meta:
        ordering = ['-date']
        indexes = [models.Index(fields=['branch', 'date'])]


class DailyClosing(BaseModel):
    """End-of-day closing ("Funga Hesabu") for one branch and one day. Totals are snapshotted at submission."""

    class Status(models.TextChoices):
        SUBMITTED = 'submitted'
        VERIFIED = 'verified'
        REJECTED = 'rejected'  # the accountant found a problem; waits for the General Manager
        RESOLVED = 'resolved'  # the General Manager settled the problem and closed the matter

    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='closings')
    day = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SUBMITTED)
    remarks = models.TextField(blank=True)
    total = models.BigIntegerField(default=0)
    expense_total = models.BigIntegerField(default=0)
    bank = models.BigIntegerField(default=0)
    lipa_namba = models.BigIntegerField(default=0)
    credit = models.BigIntegerField(default=0)  # sold on debt that day (no money yet)
    debt_cash = models.BigIntegerField(default=0)  # debt paid in cash at the shop that day
    cash_on_hand = models.BigIntegerField(default=0)
    # Where the day's cash went when the day was closed: this part to the bank (with the slip), the rest into the safe
    deposited = models.BigIntegerField(default=0)
    deposit_reference = models.CharField(max_length=60, blank=True)
    deposit_slip = models.FileField(upload_to='deposit-slips/', blank=True, null=True)
    submitted_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')  # empty when closed by the system
    auto_closed = models.BooleanField(default=False)  # closed by the system at midnight (auto mode)
    submitted_at = models.DateTimeField(auto_now_add=True)
    verified_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    verified_at = models.DateTimeField(null=True, blank=True)
    verify_note = models.TextField(blank=True)  # the accountant's comment when approving
    # Rejected by the accountant, with the reason and the evidence
    reject_reason = models.TextField(blank=True)
    reject_evidence = models.FileField(upload_to='closing-evidence/', blank=True, null=True)
    rejected_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    rejected_at = models.DateTimeField(null=True, blank=True)
    # Settled by the General Manager, with a note
    resolve_note = models.TextField(blank=True)
    resolved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-day']
        constraints = [models.UniqueConstraint(fields=['branch', 'day'], name='uniq_closing_branch_day')]

    @property
    def kept_in_safe(self) -> int:
        return self.cash_on_hand - self.deposited


class Remittance(BaseModel):
    """Cash taken out of a branch's safe on any day: deposited in the bank, or used for another purpose, with its receipt."""

    class Channel(models.TextChoices):
        BANK = 'bank'  # deposited in the company's bank account
        OTHER = 'other'  # used for another purpose (recipient holds what for)
        MOBILE = 'mobile'  # older records only
        HAND = 'hand'  # older records only

    date = models.DateTimeField()
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='remittances')
    amount = models.PositiveBigIntegerField()
    channel = models.CharField(max_length=10, choices=Channel.choices)
    recipient = models.CharField(max_length=160)
    reference = models.CharField(max_length=60, blank=True)
    note = models.TextField(blank=True)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    receipt = models.FileField(upload_to='cash-out/', blank=True, null=True)

    class Meta:
        ordering = ['-date']


class MoneyTransaction(BaseModel):
    """Company money moved by the accountant or the General Manager, outside the shop's sales and expenses:
    payroll, purchases and other payments, money coming in, transfers between accounts, and corrections.
    Bank and Lipa Namba are one company account each; the safe belongs to a branch."""

    class Kind(models.TextChoices):
        PAYMENT = 'payment'  # money out: payroll, purchases, rent, tax…
        INCOME = 'income'  # money in: capital, loan, other income
        TRANSFER = 'transfer'  # from one account to another (total unchanged)
        ADJUSTMENT = 'adjustment'  # correction to match a statement (in or out)

    class Account(models.TextChoices):
        SAFE = 'safe'
        BANK = 'bank'
        MOBILE = 'mobile'

    class Status(models.TextChoices):
        PENDING = 'pending'
        APPROVED = 'approved'
        REJECTED = 'rejected'

    PAYMENT_CATEGORIES = ['payroll', 'purchase', 'rent', 'tax', 'utilities', 'transport', 'bank_charges', 'other']
    INCOME_CATEGORIES = ['capital', 'loan', 'other_income']
    # running costs that lower the profit (stock purchases are counted through the cost of goods sold instead)
    COST_CATEGORIES = ['payroll', 'rent', 'tax', 'utilities', 'transport', 'bank_charges', 'other']

    code = models.CharField(max_length=20, unique=True)
    date = models.DateTimeField()
    kind = models.CharField(max_length=12, choices=Kind.choices)
    category = models.CharField(max_length=20, blank=True)
    amount = models.PositiveBigIntegerField()
    # the branch the money belongs to (the safe's branch; head-office money is recorded against the main store)
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='money_transactions')
    from_account = models.CharField(max_length=10, choices=Account.choices, blank=True)
    to_account = models.CharField(max_length=10, choices=Account.choices, blank=True)
    payee = models.CharField(max_length=120, blank=True)
    reference = models.CharField(max_length=60, blank=True)
    note = models.TextField()
    receipt = models.FileField(upload_to='money/', blank=True, null=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    decided_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-date']
        indexes = [models.Index(fields=['status', 'date'])]

    def __str__(self):
        return f'{self.code} {self.kind} {self.amount}'
