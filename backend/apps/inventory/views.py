from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.common.access import can_manage_products, sets_prices
from apps.common.errors import BusinessError
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from decimal import Decimal

from django.db.models import DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from apps.common.viewsets import check_branch

from .models import Product, StockCount, StockLevel, StockMovement, StockReceipt, Supplier, Transfer
from .services import apply_stock
from .serializers import (
    AddStockSerializer, PricesSerializer, ProductSerializer, save_prices, price_history, StockCountSerializer, StockLevelSerializer, StockReceiptSerializer,
    SupplierSerializer, TransferSerializer, change_transfer_status, can_delete_transfer,
)


class SupplierViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    read_pages = ['stockIn', 'inventory', 'reports']
    write_page = 'stockIn'


class ProductViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    """The catalogue is readable by every signed-in user; stock managers edit it."""

    queryset = Product.objects.select_related('category', 'unit').prefetch_related('branch_prices').all()
    serializer_class = ProductSerializer
    write_page = 'inventory'

    def check_permissions(self, request):
        if self.action == 'prices':  # the Accountant sets prices without being able to edit products
            if not (request.user.is_authenticated and sets_prices(request.user)):
                raise PermissionDenied()
            return
        super().check_permissions(request)
        if request.method not in ('GET', 'HEAD', 'OPTIONS') and not can_manage_products(request.user):
            raise PermissionDenied()

    @action(detail=True, methods=['post'])
    def prices(self, request, pk=None):
        """General Manager / Accountant: set the buying price and the selling price at each branch."""
        s = PricesSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        product = self.get_object()
        save_prices(product, s.validated_data, request.user)
        product = self.get_queryset().get(pk=product.pk)
        return Response(ProductSerializer(product, context=self.get_serializer_context()).data)

    @action(detail=True, methods=['get'], url_path='price-history')
    def price_history(self, request, pk=None):
        """Every price change of the product; only those who see prices may read it."""
        from apps.common.access import sees_sell_prices, sees_costs

        if not sees_sell_prices(request.user):
            raise PermissionDenied()
        rows = price_history(self.get_object())
        if not sees_costs(request.user):
            rows = [r for r in rows if r['kind'] != 'buy']
        return Response(rows)


class StockLevelViewSet(mixins.ListModelMixin, ScopedViewSet):
    """Stock of every product in every branch (staff need other branches' stock for transfers)."""

    queryset = StockLevel.objects.all()
    serializer_class = StockLevelSerializer
    write_page = 'inventory'

    def get_queryset(self):
        sales = StockMovement.objects.filter(
            product=OuterRef('product'), branch=OuterRef('branch'),
            reason__in=[StockMovement.Reason.SALE, StockMovement.Reason.SALE_CANCEL],
        ).values('product').annotate(t=Sum('change')).values('t')
        # sent away to other branches (transfers, and main-store dispatches)
        sent = StockMovement.objects.filter(
            product=OuterRef('product'), branch=OuterRef('branch'),
            reason__in=[StockMovement.Reason.TRANSFER_OUT, StockMovement.Reason.MAIN_OUT],
        ).values('product').annotate(t=Sum('change')).values('t')
        dec = DecimalField(max_digits=14, decimal_places=2)
        return super().get_queryset().annotate(
            sold=-Coalesce(Subquery(sales), Value(Decimal('0')), output_field=dec),
            transferred=-Coalesce(Subquery(sent), Value(Decimal('0')), output_field=dec),
        )

    @action(detail=False, methods=['post'])
    def add(self, request):
        """Add Quantity: more of an existing product arrived at a store."""
        if not can_manage_products(request.user):
            raise PermissionDenied()
        s = AddStockSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        product, branch = s.validated_data['product'], s.validated_data['branch']
        check_branch(request.user, branch)
        apply_stock(product=product, branch=branch, change=s.validated_data['qty'], reason=StockMovement.Reason.ADDED, ref=s.validated_data['note'], user=request.user)
        level = self.get_queryset().get(product=product, branch=branch)
        return Response(StockLevelSerializer(level).data, status=201)


class StockReceiptViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = StockReceipt.objects.prefetch_related('items').all()
    serializer_class = StockReceiptSerializer
    read_pages = ['stockIn', 'inventory', 'dashboard']
    write_page = 'stockIn'
    branch_fields = ['branch']


class StatusSerializer(serializers.Serializer):
    status = serializers.CharField()
    prices = serializers.ListField(child=serializers.DictField(), required=False)  # [{product_id, price}]
    received = serializers.ListField(child=serializers.DictField(), required=False)  # [{product_id, qty}]
    note = serializers.CharField(required=False, allow_blank=True, default='')
    items = serializers.ListField(child=serializers.DictField(), required=False)  # [{product_id, qty}] General Manager's edits on approval, or what was taken out on release
    signature = serializers.CharField(required=False, allow_blank=True, default='')
    carrier = serializers.CharField(required=False, allow_blank=True, default='')


class TransferViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = Transfer.objects.prefetch_related('items', 'history').all()
    serializer_class = TransferSerializer
    read_pages = ['transfers', 'inventory', 'dashboard']
    write_page = 'transfers'
    branch_fields = ['from_branch', 'to_branch']

    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        s = StatusSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        v = s.validated_data
        tr = change_transfer_status(self.get_object(), v['status'], request.user, prices={str(r.get('product_id')): int(r.get('price') or 0) for r in v.get('prices') or []}, received={str(r.get('product_id')): r.get('qty') for r in v.get('received') or []}, note=v['note'], items={str(r.get('product_id')): r.get('qty') for r in v['items']} if 'items' in v else None, signature=v['signature'], carrier=v['carrier'])
        tr = self.get_queryset().get(pk=tr.pk)
        return Response(TransferSerializer(tr, context=self.get_serializer_context()).data)

    def destroy(self, request, pk=None):
        tr = self.get_object()
        if not can_delete_transfer(tr, request.user):
            raise BusinessError('Only a transfer still waiting for approval can be deleted.', code='transfer_not_deletable', status_code=403)
        tr.delete()
        return Response(status=204)


class StockCountViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = StockCount.objects.prefetch_related('lines').all()
    serializer_class = StockCountSerializer
    read_pages = ['inventory']
    write_page = 'inventory'
    branch_fields = ['branch']

    def check_permissions(self, request):
        super().check_permissions(request)
        if request.method == 'POST' and not can_manage_products(request.user):
            raise PermissionDenied()
