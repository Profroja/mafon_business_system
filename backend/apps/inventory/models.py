from django.conf import settings
from django.db import models

from apps.common.models import BaseModel

User = settings.AUTH_USER_MODEL
QTY = dict(max_digits=12, decimal_places=2)


class Supplier(BaseModel):
    name = models.CharField(max_length=120, unique=True)
    phone = models.CharField(max_length=30, blank=True)
    location = models.CharField(max_length=120, blank=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class Product(BaseModel):
    sku = models.CharField(max_length=30, unique=True)
    name = models.CharField(max_length=160)
    category = models.ForeignKey('org.Category', on_delete=models.PROTECT, related_name='products')
    unit = models.ForeignKey('org.Unit', on_delete=models.PROTECT, related_name='products')
    buy_price = models.PositiveBigIntegerField(default=0)  # TZS, whole shillings
    sell_price = models.PositiveBigIntegerField(default=0)
    min_stock = models.DecimalField(default=0, **QTY)
    description = models.TextField(blank=True)
    image = models.FileField(upload_to='products/', blank=True, null=True)
    # a service (workshop job): no stock, no transfers; the price is agreed per job at the sale
    is_service = models.BooleanField(default=False)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return f'{self.sku} {self.name}'


class BranchPrice(models.Model):
    """Selling price of a product at one branch (prices differ between branches). Falls back to Product.sell_price."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='branch_prices')
    branch = models.ForeignKey('org.Branch', on_delete=models.CASCADE, related_name='prices')
    price = models.PositiveBigIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['product', 'branch'], name='uniq_price_product_branch')]


class PriceChange(models.Model):
    """History of every price change. Sales keep the price they were sold at; this shows when each price applied.
    kind: buy = buying price, sell = default selling price, branch = selling price at one branch."""

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='price_changes')
    kind = models.CharField(max_length=6)
    branch = models.ForeignKey('org.Branch', null=True, blank=True, on_delete=models.CASCADE, related_name='+')
    old_price = models.PositiveBigIntegerField(default=0)
    new_price = models.PositiveBigIntegerField(default=0)
    by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name='+')
    at = models.DateTimeField(auto_now_add=True)
    source = models.CharField(max_length=10, default='prices')  # prices / product / transfer

    class Meta:
        ordering = ['-at']


class StockLevel(models.Model):
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='levels')
    branch = models.ForeignKey('org.Branch', on_delete=models.CASCADE, related_name='stock')
    qty = models.DecimalField(default=0, **QTY)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['product', 'branch'], name='uniq_stock_product_branch')]


class StockMovement(models.Model):
    """Ledger of every stock change, for audit."""

    class Reason(models.TextChoices):
        OPENING = 'opening'
        SALE = 'sale'
        SALE_CANCEL = 'sale_cancel'
        RECEIPT = 'receipt'
        MAIN_OUT = 'main_out'  # main store sent goods to a branch via a stock receipt
        TRANSFER_OUT = 'transfer_out'
        TRANSFER_IN = 'transfer_in'
        COUNT = 'count'
        ADDED = 'added'  # quantity added from the stock table ("Add Quantity")

    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='movements')
    branch = models.ForeignKey('org.Branch', on_delete=models.CASCADE, related_name='movements')
    change = models.DecimalField(**QTY)
    balance = models.DecimalField(**QTY)
    reason = models.CharField(max_length=20, choices=Reason.choices)
    ref = models.CharField(max_length=40, blank=True)
    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name='+')
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-at']


class StockReceipt(BaseModel):
    class Source(models.TextChoices):
        SUPPLIER = 'supplier'
        MAIN = 'main'

    code = models.CharField(max_length=20, unique=True)
    date = models.DateTimeField()
    source = models.CharField(max_length=10, choices=Source.choices)
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT, related_name='receipts')
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='receipts')
    invoice_no = models.CharField(max_length=40)
    note = models.TextField(blank=True)
    received_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')

    class Meta:
        ordering = ['-date']


class StockReceiptItem(models.Model):
    receipt = models.ForeignKey(StockReceipt, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='+')
    qty = models.DecimalField(**QTY)
    price = models.PositiveBigIntegerField()  # unit cost


class Transfer(BaseModel):
    class Status(models.TextChoices):
        PENDING = 'pending'
        APPROVED = 'approved'
        SHIPPED = 'shipped'
        RECEIVED = 'received'
        REJECTED = 'rejected'

    code = models.CharField(max_length=20, unique=True)
    date = models.DateTimeField(auto_now_add=True)
    from_branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='transfers_out')
    to_branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='transfers_in')
    note = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    requested_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    receive_note = models.TextField(blank=True)

    class Meta:
        ordering = ['-date']


class TransferItem(models.Model):
    transfer = models.ForeignKey(Transfer, on_delete=models.CASCADE, related_name='items')
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='+')
    qty = models.DecimalField(**QTY)
    # what the receiving branch counted on arrival (None until received; less than qty = short)
    received_qty = models.DecimalField(null=True, blank=True, **QTY)


class TransferEvent(models.Model):
    transfer = models.ForeignKey(Transfer, on_delete=models.CASCADE, related_name='history')
    status = models.CharField(max_length=10, choices=Transfer.Status.choices)
    by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    at = models.DateTimeField(auto_now_add=True)
    signature = models.TextField(blank=True)  # drawn signature, a PNG data URL
    carrier = models.CharField(max_length=120, blank=True)  # on release: who took the goods out of the store
    note = models.CharField(max_length=300, blank=True)  # on cancel: the manager's reason

    class Meta:
        ordering = ['at']


class StockCount(BaseModel):
    date = models.DateTimeField(auto_now_add=True)
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='counts')
    counted_by = models.ForeignKey(User, on_delete=models.PROTECT, related_name='+')
    note = models.TextField(blank=True)

    class Meta:
        ordering = ['-date']


class StockCountLine(models.Model):
    count = models.ForeignKey(StockCount, on_delete=models.CASCADE, related_name='lines')
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name='+')
    system = models.DecimalField(**QTY)
    counted = models.DecimalField(**QTY)
