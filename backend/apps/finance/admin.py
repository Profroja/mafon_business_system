from django.contrib import admin

from .models import DailyClosing, Expense, Remittance

admin.site.register(Expense, list_display=['code', 'date', 'branch', 'purpose', 'amount', 'status'], list_filter=['branch', 'status'], search_fields=['code', 'purpose', 'payee'])
admin.site.register(DailyClosing, list_display=['day', 'branch', 'status', 'total', 'cash_on_hand'], list_filter=['branch', 'status'])
admin.site.register(Remittance, list_display=['date', 'branch', 'amount', 'channel', 'recipient'])
