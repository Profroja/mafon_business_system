from django.contrib import admin

from .models import Customer, Sale

admin.site.register(Customer, list_display=['name', 'phone', 'branch'], search_fields=['name', 'phone'])
admin.site.register(Sale, list_display=['receipt_no', 'date', 'branch', 'total', 'payment_method', 'status'], list_filter=['branch', 'status'])
