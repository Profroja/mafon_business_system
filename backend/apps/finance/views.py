from django.utils import timezone
from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.access import can_approve, can_delete_expense
from apps.common.errors import BusinessError
from apps.common.time import local_day
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from .models import DailyClosing, Expense, Remittance
from .serializers import DailyClosingSerializer, ExpenseSerializer, RemittanceSerializer, verify_closing
from .services import assert_day_open


class DecisionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['approved', 'rejected'])


class ExpenseViewSet(CreateListRetrieve, mixins.DestroyModelMixin, ScopedViewSet):
    queryset = Expense.objects.all()
    serializer_class = ExpenseSerializer
    read_pages = ['expenses', 'closing', 'cashflow', 'reports']
    write_page = 'expenses'
    branch_fields = ['branch']

    def perform_destroy(self, instance):
        if not can_delete_expense(self.request.user):
            raise BusinessError('You cannot delete expenses.', code='forbidden', status_code=403)
        # A closed day's figures are final
        assert_day_open(instance.branch, local_day(instance.date))
        if instance.receipt:
            instance.receipt.delete(save=False)
        instance.delete()

    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        if not can_approve(request.user) or request.user.role == 'auditor':
            raise BusinessError('You cannot approve expenses.', code='forbidden', status_code=403)
        s = DecisionSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        expense = self.get_object()
        if expense.status != Expense.Status.PENDING:
            raise BusinessError('This expense has already been decided.', code='stale')
        expense.status = s.validated_data['status']
        expense.decided_by = request.user
        expense.decided_at = timezone.now()
        expense.save(update_fields=['status', 'decided_by', 'decided_at', 'updated_at'])
        return Response(ExpenseSerializer(expense, context=self.get_serializer_context()).data)


class DailyClosingViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = DailyClosing.objects.all()
    serializer_class = DailyClosingSerializer
    read_pages = ['closing', 'cashflow', 'reports']
    write_page = 'closing'
    branch_fields = ['branch']

    @action(detail=True, methods=['post'])
    def verify(self, request, pk=None):
        closing = verify_closing(self.get_object(), request.user)
        return Response(DailyClosingSerializer(closing, context=self.get_serializer_context()).data)


class RemittanceViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = Remittance.objects.all()
    serializer_class = RemittanceSerializer
    read_pages = ['cashflow', 'closing']
    write_page = 'cashflow'
    branch_fields = ['branch']
