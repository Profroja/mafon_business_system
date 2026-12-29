from apps.org.models import CompanySettings
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.common.access import can_approve, can_write, can_edit_records, company_wide, granted
from apps.common.editlog import clean_reason, write_log
from apps.common.errors import BusinessError
from apps.common.fields import Base64FileField
from apps.common.models import Sequence
from apps.common.time import local_day
from apps.common.viewsets import check_branch
from apps.finance.services import assert_day_open, refresh_closing
from apps.inventory.models import Product, StockMovement
from apps.inventory.services import apply_stock
from apps.org.models import Branch

from .models import Customer, DebtPayment, Sale, SaleItem


class CustomerSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())

    class Meta:
        model = Customer
        fields = ['id', 'name', 'phone', 'email', 'address', 'branch_id', 'created_at']
        read_only_fields = ['id', 'created_at']


class SaleLineSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all(), required=False)
    # workshop: a kind of job not in the list yet; it is added as a service and offered next time
    service_name = serializers.CharField(max_length=160, required=False, allow_blank=True, write_only=True)
    qty = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'), required=False)
    price = serializers.IntegerField(min_value=1)
    width = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal('0.01'), required=False, allow_null=True)
    length = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal('0.01'), required=False, allow_null=True)
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        name = ' '.join(attrs.pop('service_name', '').split())
        if not attrs.get('product'):
            if not name:
                raise serializers.ValidationError({'product_id': 'Choose the product.'})
            attrs['product'] = workshop_service(name)
        if attrs['product'].is_service and not attrs.get('qty'):
            attrs['qty'] = Decimal(1)
        attrs['note'] = attrs.get('note', '').strip() if attrs['product'].is_service else ''
        if attrs['product'].unit.by_area:
            # sold by measurement: the quantity is the area, width x length in metres
            if not attrs.get('width') or not attrs.get('length'):
                raise BusinessError('Enter the width and length.', code='size_required')
            attrs['qty'] = (attrs['width'] * attrs['length']).quantize(Decimal('0.01'))
        else:
            attrs['width'] = attrs['length'] = None
            if not attrs.get('qty'):
                raise serializers.ValidationError({'qty': 'Enter the quantity.'})
        return attrs


def workshop_service(name: str) -> Product:
    """The service with this name, made on first use (category Huduma, unit Kazi)."""
    from apps.inventory.serializers import next_product_code
    from apps.org.models import Category, Unit

    found = Product.objects.filter(is_service=True, name__iexact=name).first()
    if found:
        return found
    cat = Category.objects.filter(name_sw='Huduma').first() or Category.objects.create(name_sw='Huduma', name_en='Services', icon='wrench')
    unit = Unit.objects.filter(name_sw='Kazi').first() or Unit.objects.create(name_sw='Kazi', name_en='Job')
    return Product.objects.create(sku=next_product_code(), name=name, category=cat, unit=unit, is_service=True)


SPLIT_METHODS = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank']


class SplitPartSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=SPLIT_METHODS)
    amount = serializers.IntegerField(min_value=1)
    reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default='')


def check_splits(method: str, splits: list | None, total: int) -> list:
    """A split payment has at least two different methods that add up exactly to the sale total."""
    if method != Sale.Payment.SPLIT:
        return []
    splits = splits or []
    if len(splits) < 2:
        raise serializers.ValidationError({'splits': 'Add at least two ways of paying.'})
    if len({p['method'] for p in splits}) != len(splits):
        raise serializers.ValidationError({'splits': 'Each way of paying can be used once.'})
    paid = sum(p['amount'] for p in splits)
    if paid != total:
        raise BusinessError(f'The parts add up to {paid:,} but the sale total is {total:,}.', code='split_mismatch', params={'paid': paid, 'total': total})
    return [{'method': p['method'], 'amount': p['amount'], 'reference': p.get('reference', '').strip()} for p in splits]


class SaleSerializer(serializers.ModelSerializer):
    customer_id = serializers.PrimaryKeyRelatedField(source='customer', queryset=Customer.objects.all(), allow_null=True, required=False)
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all(), required=False)
    seller_id = serializers.UUIDField(read_only=True)
    items = SaleLineSerializer(many=True, write_only=True)
    status = serializers.ChoiceField(choices=['completed', 'draft'])
    attachment_file = Base64FileField(source='attachment', write_only=True)
    attachment_url = serializers.SerializerMethodField()
    due_date = serializers.DateField(required=False, allow_null=True)
    credit_note = serializers.CharField(required=False, allow_blank=True, default='')
    acc_approved_by = serializers.UUIDField(source='acc_approved_by_id', read_only=True, allow_null=True)
    gm_approved_by = serializers.UUIDField(source='gm_approved_by_id', read_only=True, allow_null=True)
    rejected_by = serializers.UUIDField(source='rejected_by_id', read_only=True, allow_null=True)
    splits = SplitPartSerializer(many=True, required=False)

    class Meta:
        model = Sale
        fields = [
            'id', 'receipt_no', 'date', 'customer_id', 'seller_id', 'branch_id', 'items', 'subtotal', 'discount', 'total', 'payment_method', 'reference', 'splits', 'status', 'attachment_file', 'attachment_url',
            'due_date', 'credit_note', 'acc_approved_by', 'acc_approved_at', 'gm_approved_by', 'gm_approved_at', 'reject_reason', 'rejected_by', 'created_at',
        ]
        read_only_fields = ['id', 'receipt_no', 'date', 'subtotal', 'total', 'acc_approved_at', 'gm_approved_at', 'reject_reason', 'created_at']

    def get_attachment_url(self, obj):
        return obj.attachment.url if obj.attachment else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['items'] = [{'product_id': str(i.product_id), 'qty': float(i.qty), 'price': i.price, 'width': None if i.width is None else float(i.width), 'length': None if i.length is None else float(i.length), 'note': i.note} for i in instance.items.all()]
        data['status'] = instance.status
        if instance.payment_method == Sale.Payment.CREDIT:
            data['paid'] = debt_paid(instance)
        return data

    def validate(self, attrs):
        user = self.context['request'].user
        if not attrs.get('items'):
            raise serializers.ValidationError({'items': 'The cart is empty.'})
        branch = attrs.get('branch')
        if not company_wide(user):
            branch = user.branch
        if branch is None:
            raise serializers.ValidationError({'branch_id': 'Choose the branch making the sale.'})
        check_branch(user, branch)
        if branch.type == 'main' and not CompanySettings.get().main_store_sells:
            raise BusinessError('The main store does not sell. Transfer the goods to a branch first.', code='main_store_no_sales')
        services = [it['product'].is_service for it in attrs['items']]
        if any(services) and not all(services):
            raise BusinessError('Record workshop jobs apart from goods.', code='mixed_services')
        if not (can_write(user, 'workshop') if all(services) else can_write(user, 'pos')) or user.role == 'admin':
            raise BusinessError('You cannot record this.', code='forbidden', status_code=403)
        attrs['branch'] = branch
        subtotal = sum(round(it['qty'] * it['price']) for it in attrs['items'])
        if attrs.get('discount', 0) > subtotal:
            raise serializers.ValidationError({'discount': 'The discount is larger than the total.'})
        attrs['subtotal'] = int(subtotal)
        attrs['splits'] = check_splits(attrs.get('payment_method', 'cash'), attrs.get('splits'), attrs['subtotal'] - attrs.get('discount', 0))
        if attrs.get('payment_method') == Sale.Payment.CREDIT:
            if not attrs.get('customer'):
                raise serializers.ValidationError({'customer_id': 'Choose the customer who takes the goods on credit.'})
            due = attrs.get('due_date')
            if not due:
                raise serializers.ValidationError({'due_date': 'Enter the date the customer must pay by.'})
            if due < local_day():
                raise serializers.ValidationError({'due_date': 'The due date cannot be in the past.'})
            # nothing leaves yet, but there must be enough stock when it is approved
            from apps.inventory.models import StockLevel

            need = {}
            for it in attrs['items']:
                need[it['product']] = need.get(it['product'], 0) + it['qty']
            for product, qty in need.items():
                if product.is_service:
                    continue
                level = StockLevel.objects.filter(product=product, branch=branch).first()
                have = level.qty if level else 0
                if have < qty:
                    raise BusinessError(
                        f'Not enough stock of {product.name} at {branch.name}: {have} available.',
                        code='insufficient_stock',
                        params={'product': product.name, 'branch': branch.name, 'available': float(have)},
                    )
        else:
            attrs['due_date'] = None
            attrs['credit_note'] = ''
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        items = validated_data.pop('items')
        now = timezone.now()
        branch = validated_data['branch']
        if validated_data.get('payment_method') == Sale.Payment.CREDIT and validated_data['status'] == Sale.Status.COMPLETED:
            # a credit sale goes to the accountant, then the General Manager; the goods leave on final approval
            validated_data['status'] = Sale.Status.CREDIT_ACC
        if validated_data['status'] == Sale.Status.COMPLETED:
            assert_day_open(branch, local_day(now))
        with transaction.atomic():
            n = Sequence.next(f'sale:{branch.pk}')
            sale = Sale.objects.create(
                receipt_no=f'{branch.code}-{n:05d}',
                date=now,
                seller=user,
                total=validated_data['subtotal'] - validated_data.get('discount', 0),
                **validated_data,
            )
            for it in items:
                SaleItem.objects.create(sale=sale, product=it['product'], qty=it['qty'], price=it['price'], cost=it['product'].buy_price, width=it.get('width'), length=it.get('length'), note=it.get('note', ''))
                if sale.status == Sale.Status.COMPLETED:
                    apply_stock(product=it['product'], branch=branch, change=-it['qty'], reason=StockMovement.Reason.SALE, ref=sale.receipt_no, user=user)
        return sale


def change_sale_status(sale: Sale, new_status: str, user) -> Sale:
    """draft → completed (seller or approver), draft → cancelled."""
    own = sale.seller_id == user.pk
    # Deleting a completed sale goes through delete_sale(), which asks for the reason
    allowed = {
        ('draft', 'completed'): own or can_approve(user),
        ('draft', 'cancelled'): own or can_approve(user),
    }
    if not allowed.get((sale.status, new_status)):
        raise BusinessError('You cannot make this change to the sale.', code='sale_action_denied', status_code=403)
    with transaction.atomic():
        sale = Sale.objects.select_for_update().get(pk=sale.pk)
        if sale.status == 'completed':
            assert_day_open(sale.branch, local_day(sale.date))
        if new_status == 'completed' and sale.payment_method == Sale.Payment.CREDIT:
            sale.status = Sale.Status.CREDIT_ACC  # waits for approval; no stock moves yet
            sale.save()
            return sale
        if new_status == 'completed':
            sale.date = timezone.now()
            assert_day_open(sale.branch, local_day(sale.date))
        for it in sale.items.select_related('product'):
            if new_status == 'completed':
                apply_stock(product=it.product, branch=sale.branch, change=-it.qty, reason=StockMovement.Reason.SALE, ref=sale.receipt_no, user=user)
            elif sale.status == 'completed':
                apply_stock(product=it.product, branch=sale.branch, change=it.qty, reason=StockMovement.Reason.SALE_CANCEL, ref=sale.receipt_no, user=user)
        if new_status == 'cancelled':
            sale.cancelled_by, sale.cancelled_at = user, timezone.now()
        sale.status = new_status
        sale.save()
    return sale


def decide_credit(sale: Sale, approve: bool, reason: str, user) -> Sale:
    """Credit sale approval: the accountant first, then the General Manager; on the final yes the goods leave."""
    with transaction.atomic():
        sale = Sale.objects.select_for_update().get(pk=sale.pk)
        if sale.status == Sale.Status.CREDIT_ACC:
            if user.role != 'accountant':
                raise BusinessError('The accountant approves this credit sale first.', code='forbidden', status_code=403)
        elif sale.status == Sale.Status.CREDIT_GM:
            if user.role != 'admin':
                raise BusinessError('The General Manager gives the final approval.', code='forbidden', status_code=403)
        else:
            raise BusinessError('This credit sale is not waiting for approval.', code='stale')
        now = timezone.now()
        if not approve:
            if len((reason or '').strip()) < 3:
                raise serializers.ValidationError({'reason': 'Write the reason for rejecting.'})
            sale.status, sale.reject_reason, sale.rejected_by = Sale.Status.REJECTED, reason.strip(), user
            sale.save()
            return sale
        if sale.status == Sale.Status.CREDIT_ACC:
            sale.status, sale.acc_approved_by, sale.acc_approved_at = Sale.Status.CREDIT_GM, user, now
            sale.save()
            return sale
        # final approval: the sale counts today and the goods leave the store
        sale.date = now
        assert_day_open(sale.branch, local_day(now))
        for it in sale.items.select_related('product'):
            apply_stock(product=it.product, branch=sale.branch, change=-it.qty, reason=StockMovement.Reason.SALE, ref=sale.receipt_no, user=user)
        sale.status, sale.gm_approved_by, sale.gm_approved_at = Sale.Status.COMPLETED, user, now
        sale.save()
    return sale


def debt_paid(sale: Sale) -> int:
    return sum(sale.payments.values_list('amount', flat=True))


class DebtPaymentSerializer(serializers.ModelSerializer):
    sale_id = serializers.PrimaryKeyRelatedField(source='sale', queryset=Sale.objects.all())
    branch_id = serializers.UUIDField(read_only=True)
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)
    receipt_file = Base64FileField(source='receipt', write_only=True)
    receipt_url = serializers.SerializerMethodField()
    date = serializers.DateTimeField(required=False)

    class Meta:
        model = DebtPayment
        fields = ['id', 'code', 'sale_id', 'branch_id', 'date', 'amount', 'method', 'reference', 'note', 'receipt_file', 'receipt_url', 'recorded_by', 'created_at']
        read_only_fields = ['id', 'code', 'created_at']

    def get_receipt_url(self, obj):
        return obj.receipt.url if obj.receipt else None

    def validate(self, attrs):
        if attrs['amount'] <= 0:
            raise serializers.ValidationError({'amount': 'Enter the amount paid.'})
        if attrs['method'] != DebtPayment.Method.CASH and not attrs.get('receipt'):
            raise serializers.ValidationError({'receipt_file': 'Attach the bank slip or payment message.'})
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        sale = validated_data['sale']
        check_branch(user, sale.branch)
        if user.role == 'auditor' or (user.role == 'storekeeper' and not granted(user, 'debts')):
            raise BusinessError('You cannot record debt payments.', code='forbidden', status_code=403)
        if user.role == 'admin':
            raise BusinessError('The branch or the accountant records debt payments.', code='forbidden', status_code=403)
        now = timezone.now()
        when = validated_data.get('date') or now
        if when > now:
            raise serializers.ValidationError({'date': 'The payment date cannot be in the future.'})
        with transaction.atomic():
            sale = Sale.objects.select_for_update().get(pk=sale.pk)
            if sale.payment_method != Sale.Payment.CREDIT or sale.status != Sale.Status.COMPLETED:
                raise BusinessError('This sale has no debt to pay.', code='stale')
            balance = sale.total - debt_paid(sale)
            if validated_data['amount'] > balance:
                raise BusinessError(f'The customer owes only {balance:,}.', code='debt_overpaid', params={'balance': balance})
            if validated_data['method'] == DebtPayment.Method.CASH:
                # cash joins that day's till, so the day must still be open
                assert_day_open(sale.branch, local_day(when))
            validated_data.update(date=when, branch=sale.branch, recorded_by=user, sale=sale)
            validated_data['code'] = f'DP-{Sequence.next("debt"):04d}'
            p = DebtPayment.objects.create(**validated_data)
        return p


def debt_snapshot(p: DebtPayment) -> dict:
    return {
        'date': p.date.isoformat(), 'amount': p.amount, 'method': p.method, 'reference': p.reference, 'note': p.note,
        'receipt': p.sale.receipt_no, 'customer': p.sale.customer.name if p.sale.customer else '',
    }


def delete_debt_payment(p: DebtPayment, reason, user):
    """General Manager: remove a payment recorded by mistake (kept in the change log and the ledger)."""
    if user.role != 'admin':
        raise BusinessError('Only the General Manager can delete a debt payment.', code='forbidden', status_code=403)
    reason = clean_reason(reason)
    with transaction.atomic():
        write_log(kind='debt', record=p, code=p.code, branch=p.branch, action='delete', reason=reason, user=user, before=debt_snapshot(p))
        day = local_day(p.date)
        branch, method = p.branch, p.method
        p.delete()
        if method == DebtPayment.Method.CASH:
            refresh_closing(branch, day)


def sale_snapshot(sale: Sale) -> dict:
    return {
        'items': [{'product_id': str(i.product_id), 'qty': float(i.qty), 'price': i.price, 'width': None if i.width is None else float(i.width), 'length': None if i.length is None else float(i.length), 'note': i.note} for i in sale.items.all()],
        'discount': sale.discount,
        'subtotal': sale.subtotal,
        'total': sale.total,
        'payment_method': sale.payment_method,
        'reference': sale.reference,
        'splits': sale.splits,
        'customer_id': str(sale.customer_id) if sale.customer_id else None,
        'status': sale.status,
    }


def _assert_editor(user):
    if not can_edit_records(user):
        raise BusinessError('Only the General Manager or a Supervisor can change a recorded sale.', code='sale_action_denied', status_code=403)


class SaleEditSerializer(serializers.Serializer):
    items = SaleLineSerializer(many=True)
    discount = serializers.IntegerField(min_value=0, required=False, default=0)
    payment_method = serializers.ChoiceField(choices=Sale.Payment.choices)
    reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default='')
    splits = SplitPartSerializer(many=True, required=False)
    customer_id = serializers.PrimaryKeyRelatedField(source='customer', queryset=Customer.objects.all(), allow_null=True, required=False)
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')


def edit_sale(sale: Sale, data: dict, user) -> Sale:
    """Change a completed sale (e.g. the customer returned some goods): stock follows the difference.
    Allowed on any day, even after the day was closed; that day's closing figures are updated."""
    _assert_editor(user)
    reason = clean_reason(data.get('reason'))
    if not data.get('items'):
        raise BusinessError('Keep at least one product, or delete the sale instead.', code='sale_empty')
    with transaction.atomic():
        sale = Sale.objects.select_for_update().get(pk=sale.pk)
        if sale.status != Sale.Status.COMPLETED:
            raise BusinessError('Only a completed sale can be edited.', code='stale')
        before = sale_snapshot(sale)
        old = {}
        costs = {}
        for i in sale.items.select_related('product'):
            old[i.product_id] = old.get(i.product_id, 0) + i.qty
            costs[i.product_id] = i.cost
        new = {}
        products = {}
        for it in data['items']:
            new[it['product'].pk] = new.get(it['product'].pk, 0) + it['qty']
            products[it['product'].pk] = it['product']
        # Give back first, then take, so a swap between products never fails for lack of stock
        for pid in set(old) | set(new):
            diff = new.get(pid, 0) - old.get(pid, 0)
            product = products.get(pid) or Product.objects.get(pk=pid)
            if diff < 0:
                apply_stock(product=product, branch=sale.branch, change=-diff, reason=StockMovement.Reason.SALE_CANCEL, ref=sale.receipt_no, user=user)
        for pid in set(old) | set(new):
            diff = new.get(pid, 0) - old.get(pid, 0)
            if diff > 0:
                apply_stock(product=products[pid], branch=sale.branch, change=-diff, reason=StockMovement.Reason.SALE, ref=sale.receipt_no, user=user)
        subtotal = int(sum(round(it['qty'] * it['price']) for it in data['items']))
        discount = data.get('discount', 0)
        if discount > subtotal:
            raise BusinessError('The discount is larger than the total.', code='discount_too_large')
        sale.items.all().delete()
        for it in data['items']:
            p = it['product']
            SaleItem.objects.create(sale=sale, product=p, qty=it['qty'], price=it['price'], cost=costs.get(p.pk, p.buy_price), width=it.get('width'), length=it.get('length'), note=it.get('note', ''))
        sale.subtotal, sale.discount, sale.total = subtotal, discount, subtotal - discount
        if (sale.payment_method == Sale.Payment.CREDIT) != (data['payment_method'] == Sale.Payment.CREDIT):
            raise BusinessError('A credit sale stays a credit sale; a paid sale cannot become credit.', code='credit_locked')
        if sale.payment_method == Sale.Payment.CREDIT and subtotal - discount < debt_paid(sale):
            raise BusinessError('The new total is less than what the customer has already paid.', code='debt_overpaid', params={'balance': 0})
        sale.splits = check_splits(data['payment_method'], data.get('splits'), subtotal - discount)
        sale.payment_method = data['payment_method']
        sale.reference = '' if sale.payment_method in ('cash', 'split') else data.get('reference', '')
        if 'customer' in data:
            sale.customer = data['customer']
        sale.save()
        write_log(kind='sale', record=sale, code=sale.receipt_no, branch=sale.branch, action='edit', reason=reason, user=user, before=before, after=sale_snapshot(sale))
        refresh_closing(sale.branch, local_day(sale.date))
    return sale


def delete_sale(sale: Sale, reason, user) -> Sale:
    """Delete a sale (all goods returned, a mistake...): stock comes back and the sale stays listed as deleted, with the reason."""
    _assert_editor(user)
    reason = clean_reason(reason)
    with transaction.atomic():
        sale = Sale.objects.select_for_update().get(pk=sale.pk)
        if sale.status == Sale.Status.CANCELLED:
            raise BusinessError('This sale was already deleted.', code='stale')
        if sale.payments.exists():
            raise BusinessError('This credit sale has payments. Delete the payments first.', code='debt_has_payments')
        before = sale_snapshot(sale)
        if sale.status == Sale.Status.COMPLETED:
            for it in sale.items.select_related('product'):
                apply_stock(product=it.product, branch=sale.branch, change=it.qty, reason=StockMovement.Reason.SALE_CANCEL, ref=sale.receipt_no, user=user)
        sale.status = Sale.Status.CANCELLED
        sale.cancelled_by, sale.cancelled_at = user, timezone.now()
        sale.save()
        write_log(kind='sale', record=sale, code=sale.receipt_no, branch=sale.branch, action='delete', reason=reason, user=user, before=before)
        refresh_closing(sale.branch, local_day(sale.date))
    return sale
