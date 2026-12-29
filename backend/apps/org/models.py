from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.common.models import BaseModel


class Branch(BaseModel):
    class Type(models.TextChoices):
        MAIN = 'main', 'Stoo Kuu'  # receives from suppliers, supplies branches; sells only if CompanySettings.main_store_sells
        BRANCH = 'branch', 'Tawi'

    class Status(models.TextChoices):
        ACTIVE = 'active', 'Active'
        INACTIVE = 'inactive', 'Inactive'

    code = models.CharField(max_length=4, unique=True)
    name = models.CharField(max_length=80)
    type = models.CharField(max_length=10, choices=Type.choices, default=Type.BRANCH)
    location = models.CharField(max_length=160)
    region = models.CharField(max_length=60)
    phone = models.CharField(max_length=30, blank=True)
    manager = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name='managed_branches')
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    opened_at = models.DateField(default=timezone.localdate)

    class Meta:
        ordering = ['name']
        verbose_name_plural = 'branches'

    def __str__(self):
        return self.name


class Category(BaseModel):
    name_sw = models.CharField(max_length=80)
    name_en = models.CharField(max_length=80)
    icon = models.CharField(max_length=30, default='package')

    class Meta:
        ordering = ['name_sw']
        verbose_name_plural = 'categories'

    def __str__(self):
        return self.name_sw


class Unit(BaseModel):
    name_sw = models.CharField(max_length=40)
    name_en = models.CharField(max_length=40)
    # sold by measurement: the seller enters width x length (metres); quantity = area in m2, price is per m2
    by_area = models.BooleanField(default=False)

    class Meta:
        ordering = ['name_sw']

    def __str__(self):
        return self.name_sw


class CompanySettings(models.Model):
    """Single row (pk=1)."""

    name = models.CharField(max_length=120, default='MAFON TANZANIA LIMITED')
    tin = models.CharField(max_length=30, blank=True)
    vrn = models.CharField(max_length=30, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    email = models.EmailField(blank=True)
    address = models.CharField(max_length=255, blank=True)
    receipt_prefix = models.CharField(max_length=4, default='MAF')
    receipt_footer = models.CharField(max_length=255, blank=True)
    low_stock_alerts = models.BooleanField(default=True)
    out_of_stock_alerts = models.BooleanField(default=True)
    low_stock_threshold_pct = models.PositiveSmallIntegerField(default=100)
    notify_email = models.BooleanField(default=False)
    # Funga Hesabu: 'manual' = the supervisor closes each day; 'auto' = days left open close themselves at midnight
    icon = models.CharField(max_length=20, default='hardware')  # brand icon on the login page and sidebar
    closing_mode = models.CharField(max_length=6, default='manual')
    # False: the main store only receives and supplies; its goods are sold only after a transfer to a branch
    main_store_sells = models.BooleanField(default=True)
    # True: transfers are approved, released from the store and received, each with a drawn signature
    transfer_signatures = models.BooleanField(default=False)
    last_auto_close = models.DateField(null=True, blank=True)  # internal: the last day the auto-close ran

    class Meta:
        verbose_name_plural = 'company settings'

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return self.name
