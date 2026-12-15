from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.common.access import can_write
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from .models import Customer, Sale
from .serializers import CustomerSerializer, SaleSerializer, change_sale_status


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

    def get_permissions(self):
        if self.action == 'status':
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()
