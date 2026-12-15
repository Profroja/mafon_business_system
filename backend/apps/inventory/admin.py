from django.contrib import admin

from .models import Product, StockLevel, StockMovement, StockReceipt, Supplier, Transfer

admin.site.register(Supplier, list_display=['name', 'phone', 'location'])
admin.site.register(Product, list_display=['sku', 'name', 'category', 'unit', 'sell_price'], search_fields=['sku', 'name'])
admin.site.register(StockLevel, list_display=['product', 'branch', 'qty'], list_filter=['branch'])
admin.site.register(StockReceipt, list_display=['code', 'date', 'branch', 'source'])
admin.site.register(Transfer, list_display=['code', 'from_branch', 'to_branch', 'status'])


@admin.register(StockMovement)
class StockMovementAdmin(admin.ModelAdmin):
    """Read-only audit ledger."""

    list_display = ['at', 'product', 'branch', 'change', 'balance', 'reason', 'ref', 'user']
    list_filter = ['branch', 'reason']

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
