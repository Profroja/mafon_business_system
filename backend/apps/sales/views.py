from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.common.access import can_write
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from .models import Customer, Sale
from .serializers import CustomerSerializer, SaleEditSerializer, SaleSerializer, change_sale_status, delete_sale, edit_sale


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
    read_pages = ['sales', 'pos', 'dashboard']
    write_page = 'pos'
    branch_fields = ['branch']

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

    def get_permissions(self):
        if self.action in ('status', 'edit', 'remove'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()
