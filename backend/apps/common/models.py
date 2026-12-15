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
