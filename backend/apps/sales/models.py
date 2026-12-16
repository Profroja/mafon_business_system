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

    class Payment(models.TextChoices):
        CASH = 'cash'
        MPESA = 'mpesa'
        TIGOPESA = 'tigopesa'
        AIRTEL = 'airtel'
        BANK = 'bank'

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
    # Photo or PDF of the payment proof (M-Pesa message, bank slip, written receipt), taken at the point of sale
    attachment = models.FileField(upload_to='sale-receipts/', blank=True, null=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    cancelled_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.PROTECT, related_name='+')
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-date']
        indexes = [models.Index(fields=['branch', 'date'])]


class SaleItem(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey('inventory.Product', on_delete=models.PROTECT, related_name='+')
    qty = models.DecimalField(max_digits=12, decimal_places=2)
    price = models.PositiveBigIntegerField()  # selling price actually charged (may differ from list price)
    cost = models.PositiveBigIntegerField(default=0)  # buy price at the time of sale, for profit reports
