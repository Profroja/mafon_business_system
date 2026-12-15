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
        # No longer used: every approved expense comes off that day's cash. Kept so old rows still load.
        TAKINGS = 'takings'
        OFFICE = 'office'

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

    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='closings')
    day = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SUBMITTED)
    remarks = models.TextField(blank=True)
    total = models.BigIntegerField(default=0)
    expense_total = models.BigIntegerField(default=0)
    bank = models.BigIntegerField(default=0)
    lipa_namba = models.BigIntegerField(default=0)
    cash_on_hand = models.BigIntegerField(default=0)
    submitted_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    submitted_at = models.DateTimeField(auto_now_add=True)
    verified_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-day']
        constraints = [models.UniqueConstraint(fields=['branch', 'day'], name='uniq_closing_branch_day')]


class Remittance(BaseModel):
    """Money sent from a branch: to the bank, by mobile money, or by hand — and to whom."""

    class Channel(models.TextChoices):
        BANK = 'bank'
        MOBILE = 'mobile'
        HAND = 'hand'

    date = models.DateTimeField()
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='remittances')
    amount = models.PositiveBigIntegerField()
    channel = models.CharField(max_length=10, choices=Channel.choices)
    recipient = models.CharField(max_length=160)
    reference = models.CharField(max_length=60, blank=True)
    note = models.TextField(blank=True)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')

    class Meta:
        ordering = ['-date']
