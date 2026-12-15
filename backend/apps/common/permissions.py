from rest_framework.permissions import SAFE_METHODS, BasePermission

from .access import can_view, can_write


class PageAccess(BasePermission):
    """
    View classes set:
      read_pages  - any of these pages grants read access
      write_page  - page whose write rule governs create/update/delete (None = read-only endpoint)
    """

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        read_pages = getattr(view, 'read_pages', None)
        if request.method in SAFE_METHODS:
            return read_pages is None or can_view(user, *read_pages)
        write_page = getattr(view, 'write_page', None)
        return write_page is not None and can_write(user, write_page)
