from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as BaseUserAdmin

from .models import User


@admin.register(User)
class UserAdmin(BaseUserAdmin):
    list_display = ['username', 'name', 'email', 'role', 'branch', 'is_active']
    list_filter = ['role', 'branch', 'is_active']
    search_fields = ['username', 'name', 'email']
    ordering = ['name']
    fieldsets = BaseUserAdmin.fieldsets + (('Mafon', {'fields': ('name', 'phone', 'role', 'branch', 'permissions')}),)
    add_fieldsets = BaseUserAdmin.add_fieldsets + (('Mafon', {'fields': ('name', 'email', 'role', 'branch')}),)
