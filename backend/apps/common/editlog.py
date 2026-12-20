"""Change log for recorded sales and expenses: every edit or delete keeps the reason and a before/after copy."""

from rest_framework import mixins, serializers

from apps.common.errors import BusinessError
from apps.common.models import EditLog
from apps.common.viewsets import ScopedViewSet


def clean_reason(value) -> str:
    reason = ' '.join(str(value or '').split())
    if len(reason) < 3:
        raise BusinessError('Write the reason for this change.', code='reason_required')
    return reason[:500]


def write_log(*, kind, record, code, branch, action, reason, user, before, after=None):
    return EditLog.objects.create(kind=kind, record_id=record.pk, code=code, branch=branch, action=action, reason=reason, by=user, before=before, after=after or {})


class EditLogSerializer(serializers.ModelSerializer):
    branch_id = serializers.UUIDField(read_only=True)
    by = serializers.UUIDField(source='by_id', read_only=True)

    class Meta:
        model = EditLog
        fields = ['id', 'kind', 'record_id', 'code', 'branch_id', 'action', 'reason', 'by', 'before', 'after', 'created_at']


class EditLogViewSet(mixins.ListModelMixin, ScopedViewSet):
    queryset = EditLog.objects.all()
    serializer_class = EditLogSerializer
    read_pages = ['sales', 'expenses', 'dashboard', 'reports', 'moneyTx', 'ledger']
    branch_fields = ['branch']
