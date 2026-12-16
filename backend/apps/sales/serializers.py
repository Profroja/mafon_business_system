from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.common.access import can_approve, company_wide
from apps.common.errors import BusinessError
from apps.common.fields import Base64FileField
from apps.common.models import Sequence
from apps.common.time import local_day
from apps.common.viewsets import check_branch
from apps.finance.services import assert_day_open
from apps.inventory.models import Product, StockMovement
from apps.inventory.services import apply_stock
from apps.org.models import Branch

from .models import Customer, Sale, SaleItem


class CustomerSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())

    class Meta:
        model = Customer
        fields = ['id', 'name', 'phone', 'email', 'address', 'branch_id', 'created_at']
        read_only_fields = ['id', 'created_at']


class SaleLineSerializer(serializers.Serializer):
    product_id = serializers.PrimaryKeyRelatedField(source='product', queryset=Product.objects.all())
    qty = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    price = serializers.IntegerField(min_value=1)


class SaleSerializer(serializers.ModelSerializer):
    customer_id = serializers.PrimaryKeyRelatedField(source='customer', queryset=Customer.objects.all(), allow_null=True, required=False)
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all(), required=False)
    seller_id = serializers.UUIDField(read_only=True)
    items = SaleLineSerializer(many=True, write_only=True)
    status = serializers.ChoiceField(choices=['completed', 'draft'])
    attachment_file = Base64FileField(source='attachment', write_only=True)
    attachment_url = serializers.SerializerMethodField()

    class Meta:
        model = Sale
        fields = ['id', 'receipt_no', 'date', 'customer_id', 'seller_id', 'branch_id', 'items', 'subtotal', 'discount', 'total', 'payment_method', 'reference', 'status', 'attachment_file', 'attachment_url']
        read_only_fields = ['id', 'receipt_no', 'date', 'subtotal', 'total']

    def get_attachment_url(self, obj):
        return obj.attachment.url if obj.attachment else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['items'] = [{'product_id': str(i.product_id), 'qty': float(i.qty), 'price': i.price} for i in instance.items.all()]
        data['status'] = instance.status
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
        attrs['branch'] = branch
        subtotal = sum(round(it['qty'] * it['price']) for it in attrs['items'])
        if attrs.get('discount', 0) > subtotal:
            raise serializers.ValidationError({'discount': 'The discount is larger than the total.'})
        attrs['subtotal'] = int(subtotal)
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        items = validated_data.pop('items')
        now = timezone.now()
        branch = validated_data['branch']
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
                SaleItem.objects.create(sale=sale, product=it['product'], qty=it['qty'], price=it['price'], cost=it['product'].buy_price)
                if sale.status == Sale.Status.COMPLETED:
                    apply_stock(product=it['product'], branch=branch, change=-it['qty'], reason=StockMovement.Reason.SALE, ref=sale.receipt_no, user=user)
        return sale


def change_sale_status(sale: Sale, new_status: str, user) -> Sale:
    """draft → completed (seller or approver), draft → cancelled, completed → cancelled (approver; stock returns)."""
    own = sale.seller_id == user.pk
    allowed = {
        ('draft', 'completed'): own or can_approve(user),
        ('draft', 'cancelled'): own or can_approve(user),
        ('completed', 'cancelled'): can_approve(user),
    }
    if not allowed.get((sale.status, new_status)):
        raise BusinessError('You cannot make this change to the sale.', code='sale_action_denied', status_code=403)
    with transaction.atomic():
        sale = Sale.objects.select_for_update().get(pk=sale.pk)
        if sale.status == 'completed':
            assert_day_open(sale.branch, local_day(sale.date))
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
