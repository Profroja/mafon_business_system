from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.common.access import ALL_PAGES, company_wide
from apps.org.models import Branch

from .models import Role, User


class UserSerializer(serializers.ModelSerializer):
    branch_id = serializers.PrimaryKeyRelatedField(source='branch', queryset=Branch.objects.all(), allow_null=True, required=False)
    status = serializers.ChoiceField(choices=['active', 'blocked'], required=False)
    created_at = serializers.DateTimeField(source='date_joined', read_only=True)
    password = serializers.CharField(write_only=True, required=False, allow_blank=False, trim_whitespace=False)
    permissions = serializers.ListField(child=serializers.ChoiceField(choices=ALL_PAGES), allow_null=True, required=False)

    class Meta:
        model = User
        fields = ['id', 'name', 'username', 'email', 'phone', 'role', 'branch_id', 'status', 'created_at', 'last_login', 'permissions', 'password']
        read_only_fields = ['id', 'last_login']

    # Non-admins only get what they need to show names on screens
    LITE = {'id', 'name', 'role', 'branch_id', 'status'}

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['status'] = 'active' if instance.is_active else 'blocked'
        viewer = self.context['request'].user
        if viewer.role == 'admin' or viewer.pk == instance.pk:
            return data
        keep = self.LITE | ({'phone'} if company_wide(viewer) else set())
        return {k: v for k, v in data.items() if k in keep}

    def validate_username(self, value):
        value = value.lower().strip()
        import re

        if not re.fullmatch(r'[a-z0-9._]{3,}', value):
            raise serializers.ValidationError('Use lowercase letters, numbers, dot or _ (at least 3).')
        return value

    def validate(self, attrs):
        role = attrs.get('role', getattr(self.instance, 'role', Role.SALES))
        branch = attrs.get('branch', getattr(self.instance, 'branch', None))
        if role in ('admin', 'accountant', 'auditor'):
            attrs['branch'] = None
        elif branch is None:
            raise serializers.ValidationError({'branch_id': 'A branch is required for this role.'})
        if self.instance is None and not attrs.get('password'):
            raise serializers.ValidationError({'password': 'A password is required.'})
        if attrs.get('password'):
            # check against the details being saved (not only the stored ones), and report under "password"
            probe = self.instance or User()
            for f in ('username', 'email', 'name'):
                if f in attrs:
                    setattr(probe, f, attrs[f])
            try:
                validate_password(attrs['password'], user=probe)
            except DjangoValidationError as e:
                raise serializers.ValidationError({'password': [serializers.ErrorDetail(m, code=c) for m, c in zip(e.messages, (x.code for x in e.error_list))]})
        viewer = self.context['request'].user
        if self.instance is not None and self.instance.pk == viewer.pk:
            if attrs.get('status') == 'blocked' or ('role' in attrs and attrs['role'] != viewer.role):
                raise serializers.ValidationError({'role': 'You cannot block yourself or change your own role.'})
        return attrs

    def _apply(self, user, attrs):
        password = attrs.pop('password', None)
        status = attrs.pop('status', None)
        for k, v in attrs.items():
            setattr(user, k, v)
        if status:
            user.is_active = status == 'active'
        if password:
            user.set_password(password)
        if user.role == 'admin':
            user.permissions = None
        user.save()
        return user

    def create(self, validated_data):
        return self._apply(User(), validated_data)

    def update(self, instance, validated_data):
        return self._apply(instance, validated_data)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(trim_whitespace=False)
    remember = serializers.BooleanField(default=True)


class PasswordChangeSerializer(serializers.Serializer):
    current = serializers.CharField(trim_whitespace=False)
    new = serializers.CharField(trim_whitespace=False)
