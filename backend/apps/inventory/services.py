"""All stock changes go through apply_stock(), which locks the row, refuses to go negative and writes the ledger."""

from decimal import Decimal

from django.db import transaction

from apps.common.errors import BusinessError

from .models import StockLevel, StockMovement


def apply_stock(*, product, branch, change, reason, ref='', user=None, allow_negative=False) -> StockLevel:
    if product.is_service:
        return None  # services have no stock
    change = Decimal(str(change))
    with transaction.atomic():
        level, _ = StockLevel.objects.select_for_update().get_or_create(product=product, branch=branch)
        new_qty = level.qty + change
        if new_qty < 0 and not allow_negative:
            raise BusinessError(
                f'Not enough stock of {product.name} at {branch.name}: {level.qty} available.',
                code='insufficient_stock',
                params={'product': product.name, 'branch': branch.name, 'available': float(level.qty)},
            )
        level.qty = new_qty
        level.save(update_fields=['qty'])
        StockMovement.objects.create(product=product, branch=branch, change=change, balance=new_qty, reason=reason, ref=ref, user=user)
        return level


def set_stock(*, product, branch, qty, ref='', user=None) -> StockLevel:
    """Stock count: set the quantity to what was physically counted."""
    if product.is_service:
        return None
    qty = Decimal(str(qty))
    with transaction.atomic():
        level, _ = StockLevel.objects.select_for_update().get_or_create(product=product, branch=branch)
        change = qty - level.qty
        level.qty = qty
        level.save(update_fields=['qty'])
        if change:
            StockMovement.objects.create(product=product, branch=branch, change=change, balance=qty, reason=StockMovement.Reason.COUNT, ref=ref, user=user)
        return level
