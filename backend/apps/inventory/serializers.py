from decimal import Decimal

from django.db import models, transaction
from django.utils import timezone
from rest_framework import serializers

from apps.org.models import CompanySettings
from apps.common.access import granted, sees_costs, sees_sell_prices, sets_prices
from apps.common.errors import BusinessError
from apps.common.fields import Base64FileField
from apps.common.models import Sequence
from apps.common.viewsets import check_branch
from apps.org.models import Branch, Category, Unit

from .models import (
    BranchPrice, PriceChange, Product, StockCount, StockCountLine, StockLevel, StockMovement, StockReceipt, StockReceiptItem,
    Supplier, Transfer, TransferEvent, TransferItem,
)
from .services import apply_stock, set_stock

QTY = dict(max_digits=12, decimal_places=2)


class KeepExistingFile(Base64FileField):
    """Lets the client send back the URL it received without re-uploading the file."""

    def to_internal_value(self, data):
        if isinstance(data, str) and (data.startswith('/') or data.startswith('http')):
            raise serializers.SkipField()
        return super().to_internal_value(data)


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = ['id', 'name', 'phone', 'location']


class InitialStockSerializer(serializers.Serializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    qty = serializers.DecimalField(min_value=0, **QTY)



def next_product_code() -> str:
    """P-0001, P-0002, ... skipping any code already taken."""
    while True:
        code = f'P-{Sequence.next("product"):04d}'
        if not Product.objects.filter(sku=code).exists():
            return code

class ProductSerializer(serializers.ModelSerializer):
    category_id = serializers.PrimaryKeyRelatedField(source='category', queryset=Category.objects.all())
    unit_id = serializers.PrimaryKeyRelatedField(source='unit', queryset=Unit.objects.all())
    image = KeepExistingFile(allowed={'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'}, max_bytes=2 * 1024 * 1024)
    initial_stock = InitialStockSerializer(write_only=True, required=False, allow_null=True)

    class Meta:
        model = Product
        fields = ['id', 'sku', 'name', 'category_id', 'unit_id', 'buy_price', 'sell_price', 'min_stock', 'description', 'image', 'is_service', 'created_at', 'initial_stock']
        read_only_fields = ['id', 'created_at']
        # the product code is not asked for on the form any more: the server gives one when it is left out
        extra_kwargs = {'sku': {'required': False, 'allow_blank': True}}

    def validate_sku(self, value):
        value = value.strip().upper()
        if value and Product.objects.filter(sku=value).exclude(pk=getattr(self.instance, 'pk', None)).exists():
            raise serializers.ValidationError('This code is already used by another product.', code='unique')
        return value

    def to_representation(self, instance):
        data = super().to_representation(instance)
        user = self.context['request'].user
        data['branch_prices'] = {str(bp.branch_id): bp.price for bp in instance.branch_prices.all()}
        data['priced'] = is_priced(instance)  # everyone may know this, even without seeing the price
        if not sees_costs(user):
            data['buy_price'] = 0  # only the General Manager, Accountant and Auditor see buying prices
        if not sees_sell_prices(user):
            data['sell_price'] = 0
            data['branch_prices'] = {}
        return data

    def _keep_prices(self, validated_data):
        # only the General Manager and the Accountant set prices; others' price fields are ignored
        if not sets_prices(self.context['request'].user):
            validated_data.pop('buy_price', None)
            validated_data.pop('sell_price', None)

    def create(self, validated_data):
        initial = validated_data.pop('initial_stock', None)
        user = self.context['request'].user
        self._keep_prices(validated_data)
        with transaction.atomic():
            if not validated_data.get('sku'):
                validated_data['sku'] = next_product_code()
            product = super().create(validated_data)
            for f in ('buy_price', 'sell_price'):
                log_price(product, f.split('_')[0], 0, getattr(product, f), user, source='product')
            if initial and initial['qty'] > 0 and not product.is_service:
                check_branch(user, initial['branch'])
                apply_stock(product=product, branch=initial['branch'], change=initial['qty'], reason=StockMovement.Reason.OPENING, ref=product.sku, user=user)
        return product

    def update(self, instance, validated_data):
        validated_data.pop('initial_stock', None)
        self._keep_prices(validated_data)
        if not validated_data.get('sku'):
            validated_data.pop('sku', None)  # keep the code it already has
        for f in ('buy_price', 'sell_price'):
            if f in validated_data:
                log_price(instance, f.split('_')[0], getattr(instance, f), validated_data[f], self.context['request'].user, source='product')
        return super().update(instance, validated_data)


class PricesSerializer(serializers.Serializer):
    """Buying price, default selling price and the selling price at each branch (0 = use the default)."""

    buy_price = serializers.IntegerField(min_value=0, required=False)
    sell_price = serializers.IntegerField(min_value=0, required=False)
    branch_prices = serializers.ListField(child=serializers.DictField(), required=False)  # [{branch_id, price}]


def log_price(product, kind, old, new, user, branch=None, source='prices'):
    if int(old or 0) != int(new or 0):
        PriceChange.objects.create(product=product, kind=kind, branch=branch, old_price=int(old or 0), new_price=int(new or 0), by=user, source=source)


def set_branch_price(product, branch, price: int, user, source='prices'):
    old = BranchPrice.objects.filter(product=product, branch=branch).values_list('price', flat=True).first() or 0
    if price > 0:
        BranchPrice.objects.update_or_create(product=product, branch=branch, defaults={'price': price})
    else:
        BranchPrice.objects.filter(product=product, branch=branch).delete()
    log_price(product, 'branch', old, price, user, branch=branch, source=source)


def save_prices(product: Product, data: dict, user=None):
    with transaction.atomic():
        fields = [f for f in ('buy_price', 'sell_price') if f in data]
        for f in fields:
            log_price(product, f.split('_')[0], getattr(product, f), data[f], user)
            setattr(product, f, data[f])
        if fields:
            product.save(update_fields=[*fields, 'updated_at'])
        for row in data.get('branch_prices') or []:
            branch_id, price = row.get('branch_id'), int(row.get('price') or 0)
            branch = Branch.objects.filter(pk=branch_id).first() if branch_id else None
            if branch is None:
                continue
            set_branch_price(product, branch, price, user)


def price_history(product) -> list[dict]:
    return [
        {'id': str(c.pk), 'kind': c.kind, 'branch_id': str(c.branch_id) if c.branch_id else None, 'old_price': c.old_price, 'new_price': c.new_price, 'by': str(c.by_id) if c.by_id else None, 'at': c.at, 'source': c.source}
        for c in product.price_changes.all()[:200]
    ]


class StockLevelSerializer(serializers.ModelSerializer):
    product_id = serializers.UUIDField(read_only=True)
    branch_id = serializers.UUIDField(read_only=True)
    # net quantity sold at this branch (sales minus cancelled sales), from the stock ledger
    sold = serializers.DecimalField(read_only=True, **QTY)
    # quantity sent from this branch to other branches
    transferred = serializers.DecimalField(read_only=True, **QTY)

    class Meta:
        model = StockLevel
        fields = ['product_id', 'branch_id', 'qty', 'sold', 'transferred']


class AddStockSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all())
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    qty = serializers.DecimalField(min_value=Decimal('0.01'), **QTY)
    note = serializers.CharField(max_length=40, required=False, allow_blank=True, default='')


class LineSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all())
    qty = serializers.DecimalField(min_value=Decimal('0.01'), **QTY)
    price = serializers.IntegerField(min_value=0, required=False, default=0)


def lines_out(items):
    return [{'product_id': str(i.product_id), 'qty': float(i.qty), 'price': i.price} for i in items.all()]


class StockReceiptSerializer(serializers.ModelSerializer):
    supplier_id = serializers.PrimaryKeyRelatedField(source='supplier', queryset=Supplier.objects.all(), allow_null=True, required=False)
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    received_by = serializers.UUIDField(source='received_by_id', read_only=True)
    items = LineSerializer(many=True, write_only=True)

    class Meta:
        model = StockReceipt
        fields = ['id', 'code', 'date', 'source', 'supplier_id', 'branch_id', 'items', 'invoice_no', 'note', 'received_by']
        read_only_fields = ['id', 'code']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['items'] = lines_out(instance.items)
        return data

    def validate(self, attrs):
        if not attrs.get('items'):
            raise serializers.ValidationError({'items': 'Add at least one product.'})
        if attrs['date'] > timezone.now():
            raise serializers.ValidationError({'date': 'The date cannot be in the future.'})
        if attrs['source'] == StockReceipt.Source.SUPPLIER:
            if not attrs.get('supplier'):
                raise serializers.ValidationError({'supplier_id': 'Choose a supplier.'})
        else:
            attrs['supplier'] = None
            main = Branch.objects.filter(type=Branch.Type.MAIN).first()
            if main is None:
                raise BusinessError('No main store has been set up yet.', code='no_main_store')
            if main.pk == attrs['branch'].pk:
                raise serializers.ValidationError({'source': 'The main store cannot receive from itself.'})
            attrs['main'] = main
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        check_branch(user, validated_data['branch'])
        items = validated_data.pop('items')
        main = validated_data.pop('main', None)
        with transaction.atomic():
            receipt = StockReceipt.objects.create(code=f'GRN-{Sequence.next("grn"):04d}', received_by=user, **validated_data)
            for it in items:
                StockReceiptItem.objects.create(receipt=receipt, product=it['product'], qty=it['qty'], price=it.get('price') or 0)
                if main:
                    apply_stock(product=it['product'], branch=main, change=-it['qty'], reason=StockMovement.Reason.MAIN_OUT, ref=receipt.code, user=user)
                apply_stock(product=it['product'], branch=receipt.branch, change=it['qty'], reason=StockMovement.Reason.RECEIPT, ref=receipt.code, user=user)
        return receipt


class TransferItemSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all())
    qty = serializers.DecimalField(min_value=Decimal('0.01'), **QTY)


class TransferSerializer(serializers.ModelSerializer):
    from_branch_id = serializers.PrimaryKeyRelatedField(source='from_branch', queryset=Branch.objects.all())
    to_branch_id = serializers.PrimaryKeyRelatedField(source='to_branch', queryset=Branch.objects.all())
    requested_by = serializers.UUIDField(source='requested_by_id', read_only=True)
    items = TransferItemSerializer(many=True, write_only=True)

    class Meta:
        model = Transfer
        fields = ['id', 'code', 'date', 'from_branch_id', 'to_branch_id', 'items', 'note', 'status', 'requested_by']
        read_only_fields = ['id', 'code', 'date', 'status']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['items'] = [
            {'product_id': str(i.product_id), 'qty': float(i.qty), 'received_qty': None if i.received_qty is None else float(i.received_qty)}
            for i in instance.items.all()
        ]
        data['receive_note'] = instance.receive_note
        data['short'] = any(i.received_qty is not None and i.received_qty < i.qty for i in instance.items.all())
        data['history'] = [{'status': e.status, 'at': e.at.isoformat(), 'by': str(e.by_id), 'signature': e.signature, 'carrier': e.carrier, 'note': e.note} for e in instance.history.all()]
        return data

    def validate(self, attrs):
        if attrs['from_branch'] == attrs['to_branch']:
            raise serializers.ValidationError({'to_branch_id': 'Choose two different branches.'})
        if not attrs.get('items'):
            raise serializers.ValidationError({'items': 'Add at least one product.'})
        user = self.context['request'].user
        if user.role not in ('admin',) and user.branch_id not in (attrs['from_branch'].pk, attrs['to_branch'].pk):
            raise serializers.ValidationError({'from_branch_id': 'A transfer must involve your branch.'})
        if any(it['product'].is_service for it in attrs['items']):
            raise BusinessError('Services have no stock to transfer.', code='service_no_stock')
        unpriced = [it['product'].name for it in attrs['items'] if not is_priced(it['product'])]
        if unpriced:
            raise BusinessError(f'Waiting for the General Manager or Accountant to set the price of: {", ".join(unpriced)}.', code='not_priced')
        # stock already asked for in transfers awaiting approval is spoken for
        for it in attrs['items']:
            free = free_to_transfer(it['product'], attrs['from_branch'])
            if it['qty'] > free:
                raise serializers.ValidationError({'qty': f'Only {free.normalize():f} available at the sending branch (the rest is in transfers awaiting approval).'}, code='exceeds_available')
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        items = validated_data.pop('items')
        with transaction.atomic():
            tr = Transfer.objects.create(code=f'TRF-{Sequence.next("transfer"):04d}', requested_by=user, **validated_data)
            for it in items:
                TransferItem.objects.create(transfer=tr, product=it['product'], qty=it['qty'])
            TransferEvent.objects.create(transfer=tr, status=Transfer.Status.PENDING, by=user)
            if user.role == 'admin' and not signed_transfers():  # the General Manager's own transfer is approved and sent at once
                _ship(tr, user)
        return tr


def is_priced(product) -> bool:
    """A product can move between branches only once it has a selling price at every branch."""
    if product.is_service:
        return True  # the price is agreed per job
    if product.sell_price and product.sell_price > 0:
        return True  # the default price covers every branch
    priced = {bp.branch_id for bp in product.branch_prices.all() if bp.price > 0}
    selling = Branch.objects.filter(status='active')
    if not CompanySettings.get().main_store_sells:
        selling = selling.exclude(type='main')  # the main store never sells, so it needs no price
    return all(b in priced for b in selling.values_list('pk', flat=True))


def can_delete_transfer(tr: Transfer, user) -> bool:
    """A transfer still waiting for approval can be deleted by whoever asked for it,
    the sending branch's storekeeper or supervisor, or the General Manager."""
    if tr.status != Transfer.Status.PENDING:
        return False
    if user.role == 'admin' or tr.requested_by_id == user.pk:
        return True
    return (user.role in ('storekeeper', 'branch_manager') or granted(user, 'transfers')) and user.branch_id == tr.from_branch_id


def free_to_transfer(product, branch) -> Decimal:
    """Stock at the branch less what transfers still waiting for approval already ask for."""
    on_hand = StockLevel.objects.filter(product=product, branch=branch).values_list('qty', flat=True).first() or Decimal(0)
    asked = TransferItem.objects.filter(product=product, transfer__from_branch=branch, transfer__status__in=('pending', 'approved')).aggregate(s=models.Sum('qty'))['s'] or Decimal(0)
    return max(on_hand - asked, Decimal(0))


def transfer_actions(tr: Transfer, user) -> list[str]:
    """Same rules as nextActions() in frontend/src/pages/Transfers.tsx.

    Simple flow: the General Manager approves and ships in one step (pending -> shipped),
    then the receiving branch confirms arrival (shipped -> received)."""
    if user.role in ('auditor', 'accountant'):
        return []
    admin = user.role == 'admin'
    at_to = user.branch_id == tr.to_branch_id
    store_staff = user.role in ('branch_manager', 'storekeeper') or granted(user, 'transfers')
    if signed_transfers():
        # approve (signed) -> someone at the sending store releases the goods (signed) -> the branch receives (signed)
        if tr.status == 'pending' and admin:
            return ['approved', 'rejected']
        if tr.status == 'approved' and admin:
            return ['shipped', 'rejected']  # the manager may still cancel before the goods leave
        if tr.status == 'approved' and user.branch_id == tr.from_branch_id and store_staff:
            return ['shipped']
    elif tr.status in ('pending', 'approved') and admin:  # 'approved' only exists on older records
        return ['shipped', 'rejected']
    if tr.status == 'shipped' and (admin or (at_to and (user.role in ('branch_manager', 'storekeeper') or granted(user, 'transfers')))):
        return ['received']
    return []


def signed_transfers() -> bool:
    from apps.org.models import CompanySettings

    return CompanySettings.get().transfer_signatures


SIGNATURE_MAX = 300_000


def _check_signature(sig: str):
    if not sig or not sig.startswith('data:image/png;base64,') or len(sig) < 200:
        raise BusinessError('Sign in the box first.', code='signature_required')
    if len(sig) > SIGNATURE_MAX:
        raise BusinessError('The signature is too large.', code='signature_required')


def _release_items(tr: Transfer, items: dict | None):
    """What was actually taken out of the store: up to the approved quantity (less is allowed, 0 removes the line)."""
    if not items:
        return
    kept = 0
    for it in tr.items.all():
        raw = items.get(str(it.product_id))
        try:
            qty = it.qty if raw is None else Decimal(str(raw))
        except Exception:
            raise BusinessError('Enter a valid quantity.', code='received_invalid')
        if qty > it.qty:
            raise BusinessError('You cannot take out more than was approved.', code='release_too_many')
        if qty <= 0:
            it.delete()
            continue
        if qty != it.qty:
            it.qty = qty
            it.save(update_fields=['qty'])
        kept += 1
    if not kept:
        raise BusinessError('Take out at least one product.', code='transfer_empty')


def _edit_items(tr: Transfer, items: dict):
    """General Manager changes quantities (0 / missing = removed) before approving. items: {product_id: qty}"""
    kept = 0
    for it in tr.items.select_related('product'):
        raw = items.get(str(it.product_id))
        try:
            qty = Decimal(str(raw or 0))
        except Exception:
            raise BusinessError('Enter a valid quantity.', code='received_invalid')
        if qty <= 0:
            it.delete()
            continue
        # stock free at the sending branch, not counting what this transfer itself holds
        free = free_to_transfer(it.product, tr.from_branch) + it.qty
        if qty > free:
            raise BusinessError(f'Only {free.normalize():f} of {it.product.name} available at the sending branch.', code='exceeds_available')
        if qty != it.qty:
            it.qty = qty
            it.save(update_fields=['qty'])
        kept += 1
    if not kept:
        raise BusinessError('Leave at least one product in the transfer, or reject it.', code='transfer_empty')


def _ship(tr: Transfer, user):
    for it in tr.items.select_related('product'):
        apply_stock(product=it.product, branch=tr.from_branch, change=-it.qty, reason=StockMovement.Reason.TRANSFER_OUT, ref=tr.code, user=user)
    tr.status = Transfer.Status.SHIPPED
    tr.save(update_fields=['status', 'updated_at'])
    TransferEvent.objects.create(transfer=tr, status=Transfer.Status.SHIPPED, by=user)


def change_transfer_status(tr: Transfer, new_status: str, user, prices: dict | None = None, received: dict | None = None, note: str = '', items: dict | None = None, signature: str = '', carrier: str = ''):
    """prices: {product_id: selling price at the receiving branch} set by the General Manager on approval.
    received: {product_id: quantity counted on arrival}; missing products count as fully received."""
    if new_status not in transfer_actions(tr, user):
        raise BusinessError('You cannot make this change to the transfer.', code='transfer_action_denied', status_code=403)
    with transaction.atomic():
        tr = Transfer.objects.select_for_update().get(pk=tr.pk)
        if new_status not in transfer_actions(tr, user):  # re-check after lock
            raise BusinessError('This transfer has already changed.', code='stale')
        if new_status == 'rejected' and len((note or '').strip()) < 3:
            raise BusinessError('Write the reason for cancelling the transfer.', code='reason_required')
        signed = signed_transfers()
        approving = new_status == 'approved' or (new_status == 'shipped' and tr.status == 'pending')
        carrier = (carrier or '').strip()[:120]
        if signed and new_status in ('approved', 'shipped', 'received'):
            _check_signature(signature)
        if signed and new_status == 'shipped' and len(carrier) < 2:
            raise BusinessError('Write the name of the person taking the goods out.', code='carrier_required')
        if items is not None and approving and user.role == 'admin':
            _edit_items(tr, items)
        if signed and new_status == 'shipped':
            _release_items(tr, items)
        short = False
        for it in tr.items.select_related('product'):
            pid = str(it.product_id)
            if approving and prices and prices.get(pid) and sets_prices(user):
                set_branch_price(it.product, tr.to_branch, int(prices[pid]), user, source='transfer')
            if new_status == 'shipped':
                apply_stock(product=it.product, branch=tr.from_branch, change=-it.qty, reason=StockMovement.Reason.TRANSFER_OUT, ref=tr.code, user=user)
            elif new_status == 'received':
                raw = received.get(pid) if received else None
                try:
                    got = it.qty if raw is None else Decimal(str(raw))
                except Exception:
                    raise BusinessError("Enter the quantity received.", code="received_invalid")
                if got < 0 or got > it.qty:
                    raise BusinessError('The quantity received cannot be more than what was sent.', code='received_too_many')
                it.received_qty = got
                it.save(update_fields=['received_qty'])
                short = short or got < it.qty
                if got > 0:
                    apply_stock(product=it.product, branch=tr.to_branch, change=got, reason=StockMovement.Reason.TRANSFER_IN, ref=tr.code, user=user)
        if new_status == 'received' and short and len(note.strip()) < 3:
            raise BusinessError('Explain why less was received.', code='short_note_required')
        tr.status = new_status
        tr.receive_note = note.strip() if new_status == 'received' else tr.receive_note
        tr.save(update_fields=['status', 'receive_note', 'updated_at'])
        TransferEvent.objects.create(transfer=tr, status=new_status, by=user, signature=signature if signed else '', carrier=carrier if new_status == 'shipped' else '', note=note.strip()[:300] if new_status == 'rejected' else '')
    return tr


class CountLineSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all())
    counted = serializers.DecimalField(min_value=0, **QTY)


class StockCountSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    counted_by = serializers.UUIDField(source='counted_by_id', read_only=True)
    lines = CountLineSerializer(many=True, write_only=True)

    class Meta:
        model = StockCount
        fields = ['id', 'date', 'branch_id', 'counted_by', 'note', 'lines']
        read_only_fields = ['id', 'date']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['lines'] = [{'product_id': str(l.product_id), 'system': float(l.system), 'counted': float(l.counted)} for l in instance.lines.all()]
        return data

    def create(self, validated_data):
        user = self.context['request'].user
        check_branch(user, validated_data['branch'])
        lines = validated_data.pop('lines')
        if not lines:
            raise serializers.ValidationError({'lines': 'Count at least one product.'})
        with transaction.atomic():
            count = StockCount.objects.create(counted_by=user, **validated_data)
            for ln in lines:
                level = StockLevel.objects.filter(product=ln['product'], branch=count.branch).first()
                system = level.qty if level else 0
                StockCountLine.objects.create(count=count, product=ln['product'], system=system, counted=ln['counted'])
                set_stock(product=ln['product'], branch=count.branch, qty=ln['counted'], ref=f'COUNT-{str(count.pk)[:8]}', user=user)
        return count
