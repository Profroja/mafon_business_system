from datetime import date, datetime

from django.utils import timezone


def local_day(dt: datetime | None = None) -> date:
    """Calendar day in Tanzania time (settings.TIME_ZONE) for a datetime."""
    return timezone.localtime(dt or timezone.now()).date()
