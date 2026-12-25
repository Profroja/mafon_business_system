from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.access import can_approve, can_edit_records
from apps.common.editlog import clean_reason, write_log
from apps.common.errors import BusinessError
from apps.common.time import local_day
from apps.common.viewsets import CreateListRetrieve, ScopedViewSet

from .models import DailyClosing, Expense, MoneyTransaction, Remittance
from .serializers import (
    DailyClosingSerializer,
    ExpenseEditSerializer,
    ExpenseSerializer,
    MoneyTransactionSerializer,
    RemittanceSerializer,
    expense_snapshot,
    money_snapshot,
    verify_closing,
)
from .services import assert_account_covers, assert_safe_covers, refresh_closing


class DecisionSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['approved', 'rejected'])


class ExpenseViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = Expense.objects.all()
    serializer_class = ExpenseSerializer
    read_pages = ['expenses', 'closing', 'cashflow', 'reports']
    write_page = 'expenses'
    branch_fields = ['branch']

    def _editor(self):
        if not can_edit_records(self.request.user):
            raise BusinessError('Only the General Manager or a Supervisor can change a recorded expense.', code='forbidden', status_code=403)

    @action(detail=False, methods=['post'])
    def batch(self, request):
        """Several expenses at once, e.g. the day's fuel, lunch and repairs; or one expense split between cash and the safe."""
        from .serializers import create_expenses

        items = request.data.get('items') if isinstance(request.data, dict) else None
        created = create_expenses(items if isinstance(items, list) else [], self.get_serializer_context())
        return Response(ExpenseSerializer(created, many=True, context=self.get_serializer_context()).data, status=201)

    @action(detail=True, methods=['post'])
    def edit(self, request, pk=None):
        """General Manager / Supervisor: change a recorded expense at any time, with a reason. No approval needed."""
        self._editor()
        s = ExpenseEditSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        reason = clean_reason(s.validated_data.pop('reason', ''))
        with transaction.atomic():
            expense = Expense.objects.select_for_update().get(pk=self.get_object().pk)
            before = expense_snapshot(expense)
            old_day = local_day(expense.date)
            new_receipt = s.validated_data.pop('receipt', None)
            for k, v in s.validated_data.items():
                setattr(expense, k, v)
            if expense.paid_from == Expense.PaidFrom.SAFE and expense.status == Expense.Status.APPROVED:
                assert_safe_covers(expense.branch, expense.amount, exclude_expense=expense.pk)
            if new_receipt:
                if expense.receipt:
                    expense.receipt.delete(save=False)
                expense.receipt = new_receipt
            expense.save()
            write_log(kind='expense', record=expense, code=expense.code, branch=expense.branch, action='edit', reason=reason, user=request.user, before=before, after=expense_snapshot(expense))
            refresh_closing(expense.branch, old_day)
            refresh_closing(expense.branch, local_day(expense.date))
        return Response(ExpenseSerializer(expense, context=self.get_serializer_context()).data)

    @action(detail=True, methods=['post'], url_path='delete')
    def remove(self, request, pk=None):
        """General Manager / Supervisor: delete an expense at any time, with a reason (kept in the change log)."""
        self._editor()
        reason = clean_reason(request.data.get('reason'))
        with transaction.atomic():
            expense = Expense.objects.select_for_update().get(pk=self.get_object().pk)
            write_log(kind='expense', record=expense, code=expense.code, branch=expense.branch, action='delete', reason=reason, user=request.user, before=expense_snapshot(expense))
            if expense.receipt:
                expense.receipt.delete(save=False)
            branch, day = expense.branch, local_day(expense.date)
            expense.delete()
            refresh_closing(branch, day)
        return Response(status=204)

    def get_permissions(self):
        if self.action in ('edit', 'remove'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()

    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        if not can_approve(request.user) or request.user.role == 'auditor':
            raise BusinessError('You cannot approve expenses.', code='forbidden', status_code=403)
        s = DecisionSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        expense = self.get_object()
        if expense.status != Expense.Status.PENDING:
            raise BusinessError('This expense has already been decided.', code='stale')
        if s.validated_data['status'] == 'approved' and expense.paid_from == Expense.PaidFrom.SAFE:
            assert_safe_covers(expense.branch, expense.amount)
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
        closing = verify_closing(self.get_object(), request.user, request.data.get('note', ''))
        return Response(DailyClosingSerializer(closing, context=self.get_serializer_context()).data)

    def get_permissions(self):
        if self.action in ('reject', 'resolve'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        from .serializers import RejectClosingSerializer, reject_closing

        s = RejectClosingSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        closing = reject_closing(self.get_object(), request.user, s.validated_data['reason'], s.validated_data.get('evidence_file'))
        return Response(DailyClosingSerializer(closing, context=self.get_serializer_context()).data)

    @action(detail=True, methods=['post'])
    def resolve(self, request, pk=None):
        from .serializers import resolve_closing

        closing = resolve_closing(self.get_object(), request.user, request.data.get('note', ''))
        return Response(DailyClosingSerializer(closing, context=self.get_serializer_context()).data)


class RemittanceViewSet(CreateListRetrieve, ScopedViewSet):
    queryset = Remittance.objects.all()
    serializer_class = RemittanceSerializer
    read_pages = ['cashflow', 'closing']
    write_page = 'cashflow'
    branch_fields = ['branch']


class MoneyTransactionViewSet(CreateListRetrieve, ScopedViewSet):
    """Company money: payroll, purchases, money in, transfers and corrections (accountant and General Manager)."""

    queryset = MoneyTransaction.objects.all()
    serializer_class = MoneyTransactionSerializer
    read_pages = ['moneyTx', 'ledger', 'reports']
    write_page = 'moneyTx'
    branch_fields = ['branch']

    def get_permissions(self):
        if self.action in ('status', 'remove'):
            from rest_framework.permissions import IsAuthenticated

            return [IsAuthenticated()]
        return super().get_permissions()

    @action(detail=True, methods=['post'])
    def status(self, request, pk=None):
        """The General Manager approves or rejects a payment."""
        if request.user.role != 'admin':
            raise BusinessError('Only the General Manager approves payments.', code='forbidden', status_code=403)
        s = DecisionSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        with transaction.atomic():
            t = MoneyTransaction.objects.select_for_update().get(pk=self.get_object().pk)
            if t.status != MoneyTransaction.Status.PENDING:
                raise BusinessError('This payment has already been decided.', code='stale')
            if s.validated_data['status'] == 'approved' and t.from_account:
                assert_account_covers(t.from_account, t.amount, t.branch)
            t.status, t.decided_by, t.decided_at = s.validated_data['status'], request.user, timezone.now()
            t.save(update_fields=['status', 'decided_by', 'decided_at', 'updated_at'])
        return Response(MoneyTransactionSerializer(t, context=self.get_serializer_context()).data)

    @action(detail=True, methods=['post'], url_path='delete')
    def remove(self, request, pk=None):
        """General Manager: delete any entry with a reason. Accountant: withdraw their own entry while it waits."""
        t = self.get_object()
        user = request.user
        own_pending = user.role == 'accountant' and t.recorded_by_id == user.pk and t.status == MoneyTransaction.Status.PENDING
        if user.role != 'admin' and not own_pending:
            raise BusinessError('Only the General Manager can delete this entry.', code='forbidden', status_code=403)
        reason = clean_reason(request.data.get('reason'))
        with transaction.atomic():
            write_log(kind='money', record=t, code=t.code, branch=t.branch, action='delete', reason=reason, user=user, before=money_snapshot(t))
            if t.receipt:
                t.receipt.delete(save=False)
            t.delete()
        return Response(status=204)
