import logging

from apps.common.time import local_day

log = logging.getLogger(__name__)
_checked = {'day': None}


class AutoCloseMiddleware:
    """Auto mode for Funga Hesabu: the first API request after midnight closes the days left open.
    No scheduler needed; each worker checks at most once per day (the database keeps it to once overall)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        today = local_day()
        if _checked['day'] != today and request.path.startswith('/api/'):
            _checked['day'] = today
            try:
                from apps.finance.serializers import auto_close_days

                auto_close_days(today)
            except Exception:  # never block a request because of this
                _checked['day'] = None
                log.exception('auto close failed')
        return self.get_response(request)
