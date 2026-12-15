import base64
import binascii
import uuid

from django.core.files.base import ContentFile
from rest_framework import serializers

ALLOWED = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
}


class Base64FileField(serializers.FileField):
    """Accepts a data URL ("data:image/png;base64,...") in JSON; returns the file URL. Empty string/null clears it."""

    def __init__(self, *args, max_bytes=5 * 1024 * 1024, allowed=None, **kwargs):
        self.max_bytes = max_bytes
        self.allowed = allowed or ALLOWED
        kwargs.setdefault('required', False)
        kwargs.setdefault('allow_null', True)
        super().__init__(*args, **kwargs)

    def to_internal_value(self, data):
        if data in (None, ''):
            return None
        if not isinstance(data, str) or not data.startswith('data:') or ';base64,' not in data:
            raise serializers.ValidationError('Invalid file data.')
        header, encoded = data.split(';base64,', 1)
        mime = header[5:]
        if mime not in self.allowed:
            raise serializers.ValidationError('Unsupported file type.')
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError):
            raise serializers.ValidationError('Invalid file data.')
        if len(raw) > self.max_bytes:
            raise serializers.ValidationError('File is too large.')
        return ContentFile(raw, name=f'{uuid.uuid4().hex}.{self.allowed[mime]}')

    def to_representation(self, value):
        if not value:
            return None
        return value.url
