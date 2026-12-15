"""Uniform API errors: {"detail": "...", "code": "...", "params": {...}, "fields": {...}} so the SPA can translate them."""

from rest_framework import status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.views import exception_handler as drf_handler


class BusinessError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_code = 'invalid'

    def __init__(self, detail: str, code: str = 'invalid', params: dict | None = None, status_code: int | None = None):
        super().__init__(detail=detail, code=code)
        self.code = code
        self.params = params or {}
        if status_code:
            self.status_code = status_code


def exception_handler(exc, context):
    response = drf_handler(exc, context)
    if response is None:
        return None
    data = response.data
    if isinstance(exc, BusinessError):
        response.data = {'detail': str(exc.detail), 'code': exc.code, 'params': exc.params}
    elif isinstance(exc, ValidationError):
        fields = data if isinstance(data, dict) else {'non_field_errors': data}
        first = next(iter(fields.values()), [''])
        message = first[0] if isinstance(first, list) and first else str(first)
        # codes (e.g. "unique", "password_too_common") let the app show the message in the user's language
        codes = exc.get_codes()
        codes = codes if isinstance(codes, dict) else {'non_field_errors': codes}
        response.data = {'detail': str(message), 'code': 'validation', 'fields': fields, 'codes': codes}
    elif isinstance(data, dict) and 'detail' in data:
        code = getattr(exc, 'default_code', 'error')
        response.data = {'detail': str(data['detail']), 'code': getattr(data['detail'], 'code', code)}
    return response
