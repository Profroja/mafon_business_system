import uuid

from django.db import models, transaction


class BaseModel(models.Model):
    """UUID primary key (serialised as a string, matching the frontend ids) plus timestamps."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Sequence(models.Model):
    """Gap-free counters for human-readable document numbers (receipts, GRN, transfers, expenses)."""

    key = models.CharField(max_length=80, unique=True)
    value = models.PositiveBigIntegerField(default=0)

    @classmethod
    def next(cls, key: str) -> int:
        with transaction.atomic():
            seq, _ = cls.objects.select_for_update().get_or_create(key=key)
            seq.value += 1
            seq.save(update_fields=['value'])
            return seq.value

    def __str__(self):
        return f'{self.key}={self.value}'


class EditLog(BaseModel):
    """Every change to a recorded sale or expense (edit or delete), who made it, when, and the reason given."""

    class Kind(models.TextChoices):
        SALE = 'sale'
        EXPENSE = 'expense'
        MONEY = 'money'  # company money transactions (payroll, purchases, transfers…)
        DEBT = 'debt'

    class Action(models.TextChoices):
        EDIT = 'edit'
        DELETE = 'delete'

    kind = models.CharField(max_length=10, choices=Kind.choices)
    record_id = models.UUIDField()
    code = models.CharField(max_length=30)  # receipt number or expense code, kept after a delete
    branch = models.ForeignKey('org.Branch', on_delete=models.PROTECT, related_name='+')
    action = models.CharField(max_length=10, choices=Action.choices)
    reason = models.TextField()
    by = models.ForeignKey('accounts.User', on_delete=models.PROTECT, related_name='+')
    # the record before and after the change (after is empty for a delete)
    before = models.JSONField(default=dict)
    after = models.JSONField(default=dict)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['kind', 'record_id'])]
