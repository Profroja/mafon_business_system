from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.common.access import can_write
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from .models import Customer, Sale
from .models import DebtPayment
from .serializers import CustomerSerializer, DebtPaymentSerializer, SaleEditSerializer, SaleSerializer, change_sale_status, decide_credit, delete_debt_payment, delete_sale, edit_sale


class CustomerViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    """Customers are shared across branches (a customer may buy anywhere)."""

    queryset = Customer.objects.all()
    serializer_class = CustomerSerializer
    read_pages = ['customers', 'pos', 'sales', 'reports']
    write_page = 'customers'

    def check_permissions(self, request):
        # The POS can register a new customer even without the Customers page
        if request.method == 'POST' and can_write(request.user, 'pos'):
            return
        super().check_permissions(request)


class StatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['completed', 'cancelled'])


class SaleViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = Sale.objects.prefetch_related('items').all()
    serializer_class = SaleSerializer
    read_pages = ['sales', 'pos', 'dashboard', 'workshop']
    write_page = 'pos'
    branch_fields = ['branch']

    def check_permissions(self, request):
        # workshop jobs are recorded from the Workshop page; the serializer keeps them to services only
        if self.action == 'create' and request.user.is_authenticated and request.user.role != 'admin' and can_write(request.user, 'workshop'):
            return
        super().check_permissions(request)

    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        if not (can_write(request.user, 'pos') or can_write(request.user, 'sales')):
            raise PermissionDenied()
        s = StatusSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        sale = change_sale_status(self.get_object(), s.validated_data['status'], request.user)
        return Response(SaleSerializer(self.get_queryset().get(pk=sale.pk), context=self.get_serializer_context()).data)

    def _out(self, sale):
        return Response(SaleSerializer(self.get_queryset().get(pk=sale.pk), context=self.get_serializer_context()).data)

    @action(detail=True, methods=['post'])
    def edit(self, request, pk=None):
        """General Manager / Supervisor: change a recorded sale (with a reason)."""
        s = SaleEditSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return self._out(edit_sale(self.get_object(), s.validated_data, request.user))

    @action(detail=True, methods=['post'], url_path='delete')
    def remove(self, request, pk=None):
        """General Manager / Supervisor: delete a sale (with a reason); the stock comes back."""
        return self._out(delete_sale(self.get_object(), request.data.get('reason'), request.user))

    @action(detail=True, methods=['post'])
    def credit(self, request, pk=None):
        """Accountant, then General Manager: approve or reject a credit sale."""
        approve = request.data.get('decision') == 'approve'
        return self._out(decide_credit(self.get_object(), approve, request.data.get('reason', ''), request.user))

    def get_permissions(self):
        if self.action in ('status', 'edit', 'remove', 'credit'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()


class DebtPaymentViewSet(CreateListRetrieve, ScopedViewSet):
    """Money paid towards credit sales, on any day."""

    queryset = DebtPayment.objects.select_related('sale').all()
    serializer_class = DebtPaymentSerializer
    read_pages = ['debts', 'ledger', 'reports', 'cashflow', 'closing', 'dashboard']
    write_page = 'debts'
    branch_fields = ['branch']

    def get_permissions(self):
        if self.action in ('create', 'remove'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()

    @action(detail=True, methods=['post'], url_path='delete')
    def remove(self, request, pk=None):
        delete_debt_payment(self.get_object(), request.data.get('reason'), request.user)
        return Response(status=204)
