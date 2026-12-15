from django.contrib import admin

from .models import Branch, Category, CompanySettings, Unit

admin.site.register(Branch, list_display=['code', 'name', 'type', 'region', 'status'])
admin.site.register(Category, list_display=['name_sw', 'name_en', 'icon'])
admin.site.register(Unit, list_display=['name_sw', 'name_en'])
admin.site.register(CompanySettings)
