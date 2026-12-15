from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import serializers

from apps.common.access import can_approve, can_submit_closing, can_verify_closing
from apps.common.errors import BusinessError
from apps.common.fields import Base64FileField
from apps.common.models import Sequence
from apps.common.time import local_day
from apps.common.viewsets import check_branch
from apps.org.models import Branch

from .models import DailyClosing, Expense, Remittance
from .services import assert_day_open, assert_no_pending_expenses, day_money


class ExpenseSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)
    has_receipt = serializers.SerializerMethodField()
    receipt_url = serializers.SerializerMethodField()
    receipt_file = Base64FileField(source='receipt', write_only=True)

    class Meta:
        model = Expense
        fields = ['id', 'code', 'date', 'purpose', 'category', 'amount', 'branch_id', 'payee', 'note', 'status', 'recorded_by', 'has_receipt', 'receipt_url', 'receipt_file']
        read_only_fields = ['id', 'code', 'status', 'category']
        extra_kwargs = {'purpose': {'required': True, 'allow_blank': False}, 'payee': {'required': False, 'allow_blank': True}}

    def get_has_receipt(self, obj):
        return bool(obj.receipt)

    def get_receipt_url(self, obj):
        return obj.receipt.url if obj.receipt else None

    def validate_purpose(self, value):
        value = ' '.join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError('Type what the money was for.')
        return value

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('The amount must be more than zero.')
        return value

    def validate(self, attrs):
        if attrs['date'] > timezone.now():
            raise serializers.ValidationError({'date': 'The date cannot be in the future.'})
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        check_branch(user, validated_data['branch'])
        assert_day_open(validated_data['branch'], local_day(validated_data['date']))
        if can_approve(user):
            # A manager's own expense needs no second approval
            validated_data.update(status=Expense.Status.APPROVED, decided_by=user, decided_at=timezone.now())
        with transaction.atomic():
            return Expense.objects.create(code=f'EXP-{Sequence.next("expense"):04d}', recorded_by=user, **validated_data)


class DailyClosingSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    submitted_by = serializers.UUIDField(source='submitted_by_id', read_only=True)
    verified_by = serializers.UUIDField(source='verified_by_id', read_only=True, allow_null=True)

    class Meta:
        model = DailyClosing
        fields = [
            'id', 'branch_id', 'day', 'status', 'remarks', 'total', 'expense_total', 'bank', 'lipa_namba', 'cash_on_hand',
            'submitted_by', 'submitted_at', 'verified_by', 'verified_at',
        ]
        read_only_fields = ['id', 'status', 'total', 'expense_total', 'bank', 'lipa_namba', 'cash_on_hand', 'submitted_at', 'verified_at']

    def validate(self, attrs):
        if attrs['day'] > local_day():
            raise serializers.ValidationError({'day': 'You cannot close a day that has not happened yet.'})
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        if not can_submit_closing(user):
            raise BusinessError('You cannot close the books.', code='forbidden', status_code=403)
        check_branch(user, validated_data['branch'])
        assert_no_pending_expenses(validated_data['branch'], validated_data['day'])
        totals = day_money(validated_data['branch'], validated_data['day'])
        try:
            with transaction.atomic():
                return DailyClosing.objects.create(submitted_by=user, **validated_data, **totals)
        except IntegrityError:
            raise BusinessError('This day has already been closed.', code='already_closed')


def verify_closing(closing: DailyClosing, user) -> DailyClosing:
    if not can_verify_closing(user):
        raise BusinessError('You cannot confirm closings.', code='forbidden', status_code=403)
    if closing.status != DailyClosing.Status.SUBMITTED:
        raise BusinessError('This closing has already been confirmed.', code='stale')
    closing.status = DailyClosing.Status.VERIFIED
    closing.verified_by = user
    closing.verified_at = timezone.now()
    closing.save(update_fields=['status', 'verified_by', 'verified_at', 'updated_at'])
    return closing


class RemittanceSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)

    class Meta:
        model = Remittance
        fields = ['id', 'date', 'branch_id', 'amount', 'channel', 'recipient', 'reference', 'note', 'recorded_by']
        read_only_fields = ['id']

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('The amount must be more than zero.')
        return value

    def validate(self, attrs):
        if attrs['date'] > timezone.now():
            raise serializers.ValidationError({'date': 'The date cannot be in the future.'})
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        check_branch(user, validated_data['branch'])
        return Remittance.objects.create(recorded_by=user, **validated_data)
