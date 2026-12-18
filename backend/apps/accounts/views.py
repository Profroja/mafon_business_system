from django.contrib.auth import login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.middleware.csrf import get_token
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.utils.decorators import method_decorator
from rest_framework import mixins, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.common.errors import BusinessError
from apps.common.viewsets import ScopedViewSet

from .models import User
from .serializers import LoginSerializer, PasswordChangeSerializer, UserSerializer


@method_decorator(ensure_csrf_cookie, name='dispatch')
class CsrfView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response({'csrfToken': get_token(request)})


@method_decorator(csrf_protect, name='dispatch')
class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ident = s.validated_data['username'].strip().lower()
        password = s.validated_data['password']
        # the username first; otherwise an email, which several accounts may share: the one whose password matches
        user = User.objects.filter(username=ident).first()
        if user is None and '@' in ident:
            user = next((u for u in User.objects.filter(email=ident) if u.check_password(password)), None)
        if user is None or not user.check_password(password):
            raise BusinessError('Incorrect username or password.', code='invalid_credentials', status_code=status.HTTP_400_BAD_REQUEST)
        if not user.is_active:
            raise BusinessError('This account has been blocked.', code='blocked', status_code=status.HTTP_403_FORBIDDEN)
        login(request, user, backend='django.contrib.auth.backends.ModelBackend')
        if not s.validated_data['remember']:
            request.session.set_expiry(0)  # ends when the browser closes
        return Response(UserSerializer(user, context={'request': request}).data)


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user, context={'request': request}).data)


class PasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        s = PasswordChangeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(s.validated_data['current']):
            raise BusinessError('Your current password is incorrect.', code='wrong_password')
        try:
            validate_password(s.validated_data['new'], user=user)
        except DjangoValidationError as e:
            raise BusinessError(' '.join(e.messages), code='weak_password')
        user.set_password(s.validated_data['new'])
        user.save(update_fields=['password'])
        update_session_auth_hash(request, user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin, ScopedViewSet):
    """Everyone can list users (names for screens); only the General Manager can create or change them."""

    queryset = User.objects.select_related('branch').all()
    serializer_class = UserSerializer
    write_page = 'users'
