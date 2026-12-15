from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.common.access import can_manage_products
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from decimal import Decimal

from django.db.models import DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce

from apps.common.viewsets import check_branch

from .models import Product, StockCount, StockLevel, StockMovement, StockReceipt, Supplier, Transfer
from .services import apply_stock
from .serializers import (
    AddStockSerializer, ProductSerializer, StockCountSerializer, StockLevelSerializer, StockReceiptSerializer,
    SupplierSerializer, TransferSerializer, change_transfer_status,
)


class SupplierViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    queryset = Supplier.objects.all()
    serializer_class = SupplierSerializer
    read_pages = ['stockIn', 'inventory', 'reports']
    write_page = 'stockIn'


class ProductViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    """The catalogue is readable by every signed-in user; stock managers edit it."""

    queryset = Product.objects.select_related('category', 'unit').all()
    serializer_class = ProductSerializer
    write_page = 'inventory'

    def check_permissions(self, request):
        super().check_permissions(request)
        if request.method not in ('GET', 'HEAD', 'OPTIONS') and not can_manage_products(request.user):
            raise PermissionDenied()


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
        tr = change_transfer_status(self.get_object(), s.validated_data['status'], request.user)
        tr = self.get_queryset().get(pk=tr.pk)
        return Response(TransferSerializer(tr, context=self.get_serializer_context()).data)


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
