from django.db.models import ProtectedError
from rest_framework import mixins, viewsets
from rest_framework.exceptions import PermissionDenied

from .access import scope_branch
from .errors import BusinessError
from .permissions import PageAccess


def check_branch(user, branch):
    """Non company-wide users may only act on their own branch."""
    allowed = scope_branch(user)
    if allowed is not None and (branch is None or branch.id != allowed):
        raise PermissionDenied('You can only work with your own branch.')


class ScopedViewSet(viewsets.GenericViewSet):
    """Filters querysets to the user's branch unless they are company-wide (admin, accountant, auditor)."""

    permission_classes = [PageAccess]
    read_pages: list[str] | None = None
    write_page: str | None = None
    # Lookup(s) tying a row to a branch, e.g. ['branch'] or ['from_branch', 'to_branch'] (any match)
    branch_fields: list[str] = []

    def scope(self, qs):
        branch_id = scope_branch(self.request.user)
        if branch_id is None or not self.branch_fields:
            return qs
        from django.db.models import Q

        q = Q()
        for f in self.branch_fields:
            q |= Q(**{f'{f}_id': branch_id})
        return qs.filter(q)

    def get_queryset(self):
        return self.scope(super().get_queryset())


class CreateListRetrieve(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin):
    pass


class SafeDestroyMixin(mixins.DestroyModelMixin):
    def perform_destroy(self, instance):
        try:
            instance.delete()
        except ProtectedError:
            raise BusinessError('This item is in use and cannot be deleted.', code='in_use')
