from django.conf import settings
from django.db import models

from apps.common.models import BaseModel

User = settings.AUTH_USER_MODEL


class Customer(BaseModel):
    name = models.CharField(max_length=120)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=200, blank=True)
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='customers')

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class Sale(BaseModel):
    class Status(models.TextChoices):
        COMPLETED = 'completed'
        DRAFT = 'draft'
        CANCELLED = 'cancelled'
        # Credit sales wait for the accountant, then the General Manager, before the goods leave
        CREDIT_ACC = 'credit_acc'
        CREDIT_GM = 'credit_gm'
        REJECTED = 'rejected'

    class Payment(models.TextChoices):
        CASH = 'cash'
        MPESA = 'mpesa'
        TIGOPESA = 'tigopesa'
        AIRTEL = 'airtel'
        BANK = 'bank'
        CREDIT = 'credit'  # sold on debt (mkopo): the customer pays later, by the due date
        SPLIT = 'split'  # paid with more than one method, e.g. part cash and part M-Pesa (see splits)

    receipt_no = models.CharField(max_length=20, unique=True)
    date = models.DateTimeField()
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT, related_name='sales')
    seller = models.ForeignKey(User, on_delete=models.PROTECT, related_name='sales')
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='sales')
    subtotal = models.PositiveBigIntegerField(default=0)
    discount = models.PositiveBigIntegerField(default=0)
    total = models.PositiveBigIntegerField(default=0)
    payment_method = models.CharField(max_length=10, choices=Payment.choices, default=Payment.CASH)
    reference = models.CharField(max_length=60, blank=True)
    # payment_method='split': [{'method': 'cash', 'amount': 200000, 'reference': ''}, ...] adding up to the total
    splits = models.JSONField(default=list, blank=True)
    # Photo or PDF of the payment proof (M-Pesa message, bank slip, written receipt), taken at the point of sale
    attachment = models.FileField(upload_to='sale-receipts/', blank=True, null=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    cancelled_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    cancelled_at = models.DateTimeField(null=True, blank=True)
    # Credit sales (payment_method='credit')
    due_date = models.DateField(null=True, blank=True)
    credit_note = models.TextField(blank=True)  # e.g. the tender / LPO number
    acc_approved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    acc_approved_at = models.DateTimeField(null=True, blank=True)
    gm_approved_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    gm_approved_at = models.DateTimeField(null=True, blank=True)
    reject_reason = models.TextField(blank=True)
    rejected_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')

    class Meta:
        ordering = ['-date']
        indexes = [models.Index(fields=['branch', 'date'])]

    def parts(self) -> list[tuple[str, int, str]]:
        """(method, amount, reference) for each way the sale was paid."""
        if self.payment_method == self.Payment.SPLIT:
            return [(p['method'], int(p['amount']), p.get('reference', '')) for p in self.splits or []]
        return [(self.payment_method, self.total, self.reference)]


class SaleItem(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('inventory.Product', on_delete=models.PROTECT, related_name='+')
    qty = models.DecimalField(max_digits=12, decimal_places=2)
    price = models.PositiveBigIntegerField()  # selling price actually charged (may differ from list price)
    cost = models.PositiveBigIntegerField(default=0)  # buy price at the time of sale, for profit reports
    # sold by measurement (unit.by_area): metres entered by the seller; qty = width x length (m2)
    width = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    length = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    note = models.CharField(max_length=200, blank=True, default='')  # services: what the job was


class DebtPayment(BaseModel):
    """Money a customer paid towards a credit sale, on any day, and where it went."""

    class Method(models.TextChoices):
        CASH = 'cash'  # paid at the shop: goes into that day's cash, then the bank or safe at closing
        BANK = 'bank'  # paid into the company bank account (slip)
        MOBILE = 'mobile'  # paid to the company Lipa Namba

    code = models.CharField(max_length=20, unique=True)
    sale = models.ForeignKey(Sale, on_delete=models.PROTECT, related_name='payments')
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='debt_payments')
    date = models.DateTimeField()
    amount = models.PositiveBigIntegerField()
    method = models.CharField(max_length=10, choices=Method.choices)
    reference = models.CharField(max_length=60, blank=True)
    receipt = models.FileField(upload_to='debt-payments/', blank=True, null=True)
    note = models.CharField(max_length=200, blank=True)
    recorded_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')

    class Meta:
        ordering = ['-date']
