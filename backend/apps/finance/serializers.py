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
from .services import assert_day_open, assert_no_pending_expenses, assert_safe_covers, day_money, safe_balance


class ExpenseSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)
    has_receipt = serializers.SerializerMethodField()
    receipt_url = serializers.SerializerMethodField()
    receipt_file = Base64FileField(source='receipt', write_only=True)

    class Meta:
        model = Expense
        fields = ['id', 'code', 'date', 'purpose', 'category', 'amount', 'branch_id', 'payee', 'note', 'paid_from', 'status', 'recorded_by', 'has_receipt', 'receipt_url', 'receipt_file']
        read_only_fields = ['id', 'code', 'status', 'category']
        extra_kwargs = {'purpose': {'required': True, 'allow_blank': False}, 'payee': {'required': False, 'allow_blank': True}, 'paid_from': {'required': True}}

    def validate_paid_from(self, value):
        if value not in (Expense.PaidFrom.TAKINGS, Expense.PaidFrom.SAFE):
            raise serializers.ValidationError('Choose where the money comes from: the day\'s cash or the safe.')
        return value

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
        if validated_data['paid_from'] == Expense.PaidFrom.SAFE:
            assert_safe_covers(validated_data['branch'], validated_data['amount'])
        if can_approve(user):
            # A manager's own expense needs no second approval
            validated_data.update(status=Expense.Status.APPROVED, decided_by=user, decided_at=timezone.now())
        with transaction.atomic():
            return Expense.objects.create(code=f'EXP-{Sequence.next("expense"):04d}', recorded_by=user, **validated_data)


def create_expenses(items: list, context) -> list:
    """Several expenses saved together (all or none). An expense split between the day's cash and the safe
    arrives as one item per source. The safe must cover all the safe parts together."""
    if not items:
        raise serializers.ValidationError({'items': 'Add at least one expense.'})
    if len(items) > 50:
        raise serializers.ValidationError({'items': 'At most 50 expenses at once.'})
    checked = []
    safe_need: dict = {}
    for i, data in enumerate(items):
        s = ExpenseSerializer(data=data, context=context)
        if not s.is_valid():
            raise serializers.ValidationError({'items': {i: s.errors}})
        v = s.validated_data
        if v['paid_from'] == Expense.PaidFrom.SAFE:
            safe_need[v['branch']] = safe_need.get(v['branch'], 0) + v['amount']
        checked.append(s)
    for branch, need in safe_need.items():
        assert_safe_covers(branch, need)
    with transaction.atomic():
        out = [s.save() for s in checked]
    return out


def expense_snapshot(e: Expense) -> dict:
    return {'date': e.date.isoformat(), 'purpose': e.purpose, 'amount': e.amount, 'payee': e.payee, 'note': e.note, 'paid_from': e.paid_from, 'status': e.status, 'has_receipt': bool(e.receipt)}


class ExpenseEditSerializer(serializers.Serializer):
    date = serializers.DateTimeField()
    purpose = serializers.CharField(max_length=160)
    amount = serializers.IntegerField(min_value=1)
    payee = serializers.CharField(max_length=120, required=False, allow_blank=True, default='')
    note = serializers.CharField(required=False, allow_blank=True, default='')
    paid_from = serializers.ChoiceField(choices=[Expense.PaidFrom.TAKINGS, Expense.PaidFrom.SAFE], required=False)
    receipt_file = Base64FileField(source='receipt', required=False, allow_null=True)
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True, default='')

    def validate_purpose(self, value):
        value = ' '.join(value.split())
        if len(value) < 2:
            raise serializers.ValidationError('Type what the money was for.')
        return value

    def validate_date(self, value):
        if value > timezone.now():
            raise serializers.ValidationError('The date cannot be in the future.')
        return value


class DailyClosingSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    submitted_by = serializers.UUIDField(source='submitted_by_id', read_only=True)
    verified_by = serializers.UUIDField(source='verified_by_id', read_only=True, allow_null=True)
    deposited = serializers.IntegerField(min_value=0, required=False, default=0)
    deposit_slip_file = Base64FileField(source='deposit_slip', write_only=True)
    deposit_slip_url = serializers.SerializerMethodField()
    kept_in_safe = serializers.IntegerField(read_only=True)
    rejected_by = serializers.UUIDField(source='rejected_by_id', read_only=True, allow_null=True)
    resolved_by = serializers.UUIDField(source='resolved_by_id', read_only=True, allow_null=True)
    reject_evidence_url = serializers.SerializerMethodField()

    class Meta:
        model = DailyClosing
        fields = [
            'id', 'branch_id', 'day', 'status', 'remarks', 'total', 'expense_total', 'bank', 'lipa_namba', 'credit', 'debt_cash', 'cash_on_hand',
            'deposited', 'deposit_reference', 'deposit_slip_file', 'deposit_slip_url', 'kept_in_safe',
            'submitted_by', 'auto_closed', 'submitted_at', 'verified_by', 'verified_at', 'verify_note',
            'reject_reason', 'reject_evidence_url', 'rejected_by', 'rejected_at', 'resolve_note', 'resolved_by', 'resolved_at',
        ]
        read_only_fields = ['id', 'status', 'verify_note', 'reject_reason', 'rejected_at', 'resolve_note', 'resolved_at', 'total', 'expense_total', 'bank', 'lipa_namba', 'credit', 'debt_cash', 'cash_on_hand', 'submitted_at', 'verified_at']

    def get_deposit_slip_url(self, obj):
        return obj.deposit_slip.url if obj.deposit_slip else None

    def get_reject_evidence_url(self, obj):
        return obj.reject_evidence.url if obj.reject_evidence else None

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
        # The day's cash goes to the bank (slip required) and/or into the safe
        deposited = validated_data.get('deposited', 0)
        if deposited > max(totals['cash_on_hand'], 0):
            raise serializers.ValidationError({'deposited': 'The bank deposit cannot be more than the cash on hand.'})
        if deposited and not validated_data.get('deposit_slip'):
            raise serializers.ValidationError({'deposit_slip_file': 'Attach the bank deposit slip.'})
        if not deposited:
            validated_data.pop('deposit_slip', None)
            validated_data['deposit_reference'] = ''
        try:
            with transaction.atomic():
                return DailyClosing.objects.create(submitted_by=user, **validated_data, **totals)
        except IntegrityError:
            raise BusinessError('This day has already been closed.', code='already_closed')


AUTO_CLOSE_LOOKBACK = 7  # days


def auto_close_days(today=None) -> int:
    """Auto mode: every branch day before today that had activity and was not closed is closed by the system.
    The day's cash goes to the safe (no bank deposit). Runs once per day; returns how many days were closed."""
    from datetime import timedelta

    from apps.org.models import Branch, CompanySettings

    today = today or local_day()
    cs = CompanySettings.get()
    if cs.closing_mode != 'auto' or cs.last_auto_close == today:
        return 0
    with transaction.atomic():
        cs = CompanySettings.objects.select_for_update().get(pk=cs.pk)
        if cs.last_auto_close == today:  # another request got here first
            return 0
        made = 0
        for branch in Branch.objects.filter(status='active'):
            for back in range(AUTO_CLOSE_LOOKBACK, 0, -1):
                day = today - timedelta(days=back)
                if DailyClosing.objects.filter(branch=branch, day=day).exists():
                    continue
                totals = day_money(branch, day)
                if not any(totals.get(k) for k in ('total', 'expense_total', 'bank', 'lipa_namba', 'credit', 'debt_cash')):
                    continue  # nothing happened that day
                DailyClosing.objects.create(branch=branch, day=day, submitted_by=None, auto_closed=True, remarks='', **totals)
                made += 1
        cs.last_auto_close = today
        cs.save(update_fields=['last_auto_close'])
    return made


def verify_closing(closing: DailyClosing, user, note: str = '') -> DailyClosing:
    if not can_verify_closing(user, closing):
        raise BusinessError('You cannot confirm closings.', code='forbidden', status_code=403)
    if closing.status != DailyClosing.Status.SUBMITTED:
        raise BusinessError('This closing has already been confirmed.', code='stale')
    closing.status = DailyClosing.Status.VERIFIED
    closing.verified_by = user
    closing.verified_at = timezone.now()
    closing.verify_note = (note or '').strip()[:1000]
    closing.save(update_fields=['status', 'verified_by', 'verified_at', 'verify_note', 'updated_at'])
    return closing


def reject_closing(closing: DailyClosing, user, reason: str, evidence=None) -> DailyClosing:
    """The accountant rejects a closed day, giving the reason and evidence; it goes to the General Manager."""
    if not can_verify_closing(user, closing):
        raise BusinessError('You cannot review closings.', code='forbidden', status_code=403)
    if closing.status != DailyClosing.Status.SUBMITTED:
        raise BusinessError('This closing has already been reviewed.', code='stale')
    if len((reason or '').strip()) < 5:
        raise serializers.ValidationError({'reason': 'Write the reason for rejecting.'})
    closing.status = DailyClosing.Status.REJECTED
    closing.reject_reason = reason.strip()
    if evidence:
        closing.reject_evidence = evidence
    closing.rejected_by = user
    closing.rejected_at = timezone.now()
    closing.save()
    return closing


def resolve_closing(closing: DailyClosing, user, note: str) -> DailyClosing:
    """The General Manager settles a rejected closing with a note, which closes the matter."""
    if user.role != 'admin':
        raise BusinessError('Only the General Manager can close a rejected day.', code='forbidden', status_code=403)
    if closing.status != DailyClosing.Status.REJECTED:
        raise BusinessError('This closing is not waiting for the General Manager.', code='stale')
    if len((note or '').strip()) < 5:
        raise serializers.ValidationError({'note': 'Write how the problem was settled.'})
    closing.status = DailyClosing.Status.RESOLVED
    closing.resolve_note = note.strip()
    closing.resolved_by = user
    closing.resolved_at = timezone.now()
    closing.save()
    return closing


class RejectClosingSerializer(serializers.Serializer):
    reason = serializers.CharField()
    evidence_file = Base64FileField(required=False, allow_null=True)


class RemittanceSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)
    channel = serializers.ChoiceField(choices=[Remittance.Channel.BANK, Remittance.Channel.OTHER])
    receipt_file = Base64FileField(source='receipt', write_only=True)
    receipt_url = serializers.SerializerMethodField()

    class Meta:
        model = Remittance
        fields = ['id', 'date', 'branch_id', 'amount', 'channel', 'recipient', 'reference', 'note', 'recorded_by', 'receipt_file', 'receipt_url']
        read_only_fields = ['id']

    def get_receipt_url(self, obj):
        return obj.receipt.url if obj.receipt else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['channel'] = instance.channel  # older records may use other channels
        return data

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('The amount must be more than zero.')
        return value

    def validate(self, attrs):
        if attrs['date'] > timezone.now():
            raise serializers.ValidationError({'date': 'The date cannot be in the future.'})
        if not attrs.get('recipient', '').strip():
            raise serializers.ValidationError({'recipient': 'This field is required.'})
        if not attrs.get('receipt'):
            raise serializers.ValidationError({'receipt_file': 'Attach the receipt.'})
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        branch = validated_data['branch']
        check_branch(user, branch)
        with transaction.atomic():
            # Lock the branch so two people cannot take out the same cash at once
            Branch.objects.select_for_update().get(pk=branch.pk)
            available = safe_balance(branch)
            if validated_data['amount'] > available:
                raise BusinessError(
                    f'Only {available:,} is in the safe of {branch.name}.',
                    code='safe_short',
                    params={'available': available, 'branch': branch.name},
                )
            return Remittance.objects.create(recorded_by=user, **validated_data)


# ── Company money transactions ─────────────────────────────────────────────

from .models import MoneyTransaction  # noqa: E402
from .services import assert_account_covers  # noqa: E402


def can_record_money(user) -> bool:
    """The accountant and the General Manager record company money; the General Manager approves payments."""
    return user.role in ('admin', 'accountant')


def money_needs_approval(t: MoneyTransaction) -> bool:
    """Money leaving the company (payments, and corrections that take money out) waits for the General Manager."""
    return t.kind == MoneyTransaction.Kind.PAYMENT or (t.kind == MoneyTransaction.Kind.ADJUSTMENT and bool(t.from_account))


class MoneyTransactionSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all())
    recorded_by = serializers.UUIDField(source='recorded_by_id', read_only=True)
    decided_by = serializers.UUIDField(source='decided_by_id', read_only=True)
    receipt_url = serializers.SerializerMethodField()
    receipt_file = Base64FileField(source='receipt', write_only=True, required=False, allow_null=True)

    class Meta:
        model = MoneyTransaction
        fields = [
            'id', 'code', 'date', 'kind', 'category', 'amount', 'branch_id', 'from_account', 'to_account', 'payee', 'reference', 'note',
            'status', 'recorded_by', 'decided_by', 'decided_at', 'receipt_url', 'receipt_file', 'created_at',
        ]
        read_only_fields = ['id', 'code', 'status', 'decided_at', 'created_at']
        extra_kwargs = {'from_account': {'required': False}, 'to_account': {'required': False}, 'category': {'required': False}}

    def get_receipt_url(self, obj):
        return obj.receipt.url if obj.receipt else None

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError('The amount must be more than zero.')
        return value

    def validate_note(self, value):
        value = ' '.join(str(value).split())
        if len(value) < 3:
            raise serializers.ValidationError('Write what this money was for.')
        return value

    def validate(self, attrs):
        K = MoneyTransaction.Kind
        kind, src, dst, cat = attrs['kind'], attrs.get('from_account', ''), attrs.get('to_account', ''), attrs.get('category', '')
        if attrs['date'] > timezone.now():
            raise serializers.ValidationError({'date': 'The date cannot be in the future.'})
        if kind == K.PAYMENT:
            if not src or dst:
                raise serializers.ValidationError({'from_account': 'Choose the account the money is paid from.'})
            if cat not in MoneyTransaction.PAYMENT_CATEGORIES:
                raise serializers.ValidationError({'category': 'Choose what the payment is for.'})
        elif kind == K.INCOME:
            if not dst or src:
                raise serializers.ValidationError({'to_account': 'Choose the account the money goes into.'})
            if cat not in MoneyTransaction.INCOME_CATEGORIES:
                raise serializers.ValidationError({'category': 'Choose where the money comes from.'})
        elif kind == K.TRANSFER:
            if not src or not dst or src == dst:
                raise serializers.ValidationError({'to_account': 'Choose two different accounts.'})
            attrs['category'] = ''
        else:
            if bool(src) == bool(dst):
                raise serializers.ValidationError({'from_account': 'A correction adds to one account or takes from one account.'})
            attrs['category'] = ''
        return attrs

    def create(self, validated_data):
        user = self.context['request'].user
        if not can_record_money(user):
            raise BusinessError('Only the accountant or the General Manager can record company money.', code='forbidden', status_code=403)
        t = MoneyTransaction(recorded_by=user, **validated_data)
        # the General Manager's own entries, money coming in and transfers count at once
        if user.role == 'admin' or not money_needs_approval(t):
            t.status, t.decided_by, t.decided_at = MoneyTransaction.Status.APPROVED, user, timezone.now()
        with transaction.atomic():
            if t.status == MoneyTransaction.Status.APPROVED and t.from_account:
                assert_account_covers(t.from_account, t.amount, t.branch)
            t.code = f'TRX-{Sequence.next("money"):04d}'  # numbered only once accepted: no gaps
            t.save()
        return t


def money_snapshot(t: MoneyTransaction) -> dict:
    return {
        'date': t.date.isoformat(), 'kind': t.kind, 'category': t.category, 'amount': t.amount, 'from_account': t.from_account,
        'to_account': t.to_account, 'payee': t.payee, 'reference': t.reference, 'note': t.note, 'status': t.status,
    }
