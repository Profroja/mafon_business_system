from django.db import transaction
from rest_framework import mixins
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.access import can_manage_products, can_write
from apps.common.viewsets import SafeDestroyMixin, ScopedViewSet
from rest_framework.exceptions import PermissionDenied

from .models import Branch, Category, CompanySettings, Unit
from .serializers import BranchSerializer, CategorySerializer, CompanySettingsSerializer, UnitSerializer


class BranchViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    """Every signed-in user can read branches (names, transfers, filters). Only the General Manager edits them."""

    queryset = Branch.objects.select_related('manager').all()
    serializer_class = BranchSerializer
    write_page = 'branches'

    def perform_save(self, serializer):
        with transaction.atomic():
            branch = serializer.save()
            if branch.type == Branch.Type.MAIN:  # only one main store
                Branch.objects.filter(type=Branch.Type.MAIN).exclude(pk=branch.pk).update(type=Branch.Type.BRANCH)

    def perform_create(self, serializer):
        if self.request.user.role != 'admin':
            raise PermissionDenied()
        self.perform_save(serializer)

    def perform_update(self, serializer):
        if self.request.user.role != 'admin':
            raise PermissionDenied()
        self.perform_save(serializer)


class _Reference(mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, SafeDestroyMixin, ScopedViewSet):
    write_page = 'settings'


class CategoryViewSet(_Reference):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer


class UnitViewSet(_Reference):
    queryset = Unit.objects.all()
    serializer_class = UnitSerializer

    def check_permissions(self, request):
        # whoever adds products may add a missing unit from the product form; changing or deleting units stays in Settings
        if request.method == 'POST' and request.user.is_authenticated and can_manage_products(request.user):
            return
        super().check_permissions(request)


class BrandView(APIView):
    """Company name for the login page and the app title, before anyone logs in."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        cs = CompanySettings.get()
        return Response({'name': cs.name, 'icon': cs.icon})


class CompanySettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(CompanySettingsSerializer(CompanySettings.get()).data)

    def patch(self, request):
        if not can_write(request.user, 'settings'):
            raise PermissionDenied()
        s = CompanySettingsSerializer(CompanySettings.get(), data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(s.data)
