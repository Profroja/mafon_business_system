from django.contrib.auth import get_user_model
from rest_framework import serializers

from .models import Branch, Category, CompanySettings, Unit


class BranchSerializer(serializers.ModelSerializer):
    manager_id = serializers.PrimaryKeyRelatedField(source='manager', queryset=get_user_model().objects.all(), allow_null=True, required=False)

    class Meta:
        model = Branch
        fields = ['id', 'code', 'name', 'type', 'location', 'region', 'phone', 'manager_id', 'status', 'opened_at']

    def validate_code(self, value):
        return value.strip().upper()


class LocalizedNameMixin(serializers.Serializer):
    """Exposes name_sw/name_en as {"name": {"sw": ..., "en": ...}} like the frontend expects."""

    # write-only: the model has no `name`; to_representation builds it from name_sw/name_en
    name = serializers.DictField(child=serializers.CharField(allow_blank=True), write_only=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['name'] = {'sw': instance.name_sw, 'en': instance.name_en}
        return data

    def validate_name(self, value):
        sw = (value.get('sw') or '').strip()
        en = (value.get('en') or '').strip() or sw
        if not sw:
            raise serializers.ValidationError('The Swahili name is required.')
        return {'sw': sw, 'en': en}

    def _split(self, data):
        name = data.pop('name', None)
        if name:
            data['name_sw'], data['name_en'] = name['sw'], name['en']
        return data

    def create(self, validated_data):
        return super().create(self._split(validated_data))

    def update(self, instance, validated_data):
        return super().update(instance, self._split(validated_data))


class CategorySerializer(LocalizedNameMixin, serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ['id', 'name', 'icon']


class UnitSerializer(LocalizedNameMixin, serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = ['id', 'name', 'by_area']

    def validate_name(self, value):
        value = super().validate_name(value)
        same = Unit.objects.filter(name_sw__iexact=value['sw']) | Unit.objects.filter(name_en__iexact=value['en'])
        if self.instance is not None:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError('This unit already exists.', code='unique')
        return value


class CompanySettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = CompanySettings
        exclude = ['id', 'last_auto_close']

    def validate_closing_mode(self, v):
        if v not in ('manual', 'auto'):
            raise serializers.ValidationError('Choose manual or auto.')
        return v
