import uuid

from django.contrib.auth.models import AbstractUser, UserManager as DjangoUserManager
from django.db import models


class Role(models.TextChoices):
    ADMIN = 'admin', 'Meneja Mkuu'
    ACCOUNTANT = 'accountant', 'Mhasibu'
    AUDITOR = 'auditor', 'Mkaguzi'
    BRANCH_MANAGER = 'branch_manager', 'Supervisor'
    SALES = 'sales', 'Mhudumu wa Mauzo'
    STOREKEEPER = 'storekeeper', 'Msimamizi wa Stoo'


class UserManager(DjangoUserManager):
    def create_superuser(self, username, email=None, password=None, **extra):
        extra.setdefault('role', Role.ADMIN)
        extra.setdefault('name', username)
        return super().create_superuser(username, email, password, **extra)


class User(AbstractUser):
    """A person who signs in. Blocked accounts have is_active = False."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField('full name', max_length=120)
    # optional, and several people may share one (e.g. a branch's email)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=30, blank=True)
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.SALES)
    branch = models.ForeignKey('org.Branch', null=True, blank=True, on_delete=models.PROTECT, related_name='staff')
    # Custom page access (list of page keys); null = the role's default pages
    permissions = models.JSONField(null=True, blank=True)

    REQUIRED_FIELDS = ['name']
    objects = UserManager()

    class Meta:
        ordering = ['name']

    def save(self, *args, **kwargs):
        self.username = self.username.lower().strip()
        self.email = (self.email or '').lower().strip()
        super().save(*args, **kwargs)

    def __str__(self):
        return f'{self.name} ({self.username})'
