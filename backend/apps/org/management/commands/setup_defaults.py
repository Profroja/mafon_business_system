"""Starting reference data from the client's brief: units of measure and product categories. Safe to run twice."""

from django.core.management.base import BaseCommand

from apps.org.models import Category, CompanySettings, Unit

UNITS = [('Kipande', 'Piece'), ('Fungu', 'Bundle'), ('Kilo', 'Kilogram'), ('Mita', 'Metre'), ('Bando', 'Bale'), ('Box', 'Box')]
CATEGORIES = [
    ('Misumari', 'Nails', 'hammer'),
    ('Bati', 'Roofing Sheets', 'roof'),
    ('Mabomba ya Chuma', 'Steel Pipes', 'pipe'),
    ('Pembe za Chuma', 'Angle Bars', 'ruler'),
    ('Nondo', 'Rebar', 'rebar'),
    ('Flat Bars', 'Flat Bars', 'ruler'),
    ('Square Pipes', 'Square Pipes', 'pipe'),
    ('Vifaa vya Kuchomelea', 'Welding Electrodes', 'flame'),
    ('Shiti na Mabati ya Chuma', 'Metal Sheets & Plates', 'layers'),
    ('Vifaa vya Paa', 'Roofing Accessories', 'wrench'),
]


class Command(BaseCommand):
    help = 'Create the default units and product categories (skips any that already exist).'

    def handle(self, *args, **opts):
        CompanySettings.get()
        u = sum(Unit.objects.get_or_create(name_sw=sw, defaults={'name_en': en})[1] for sw, en in UNITS)
        c = sum(Category.objects.get_or_create(name_sw=sw, defaults={'name_en': en, 'icon': icon})[1] for sw, en, icon in CATEGORIES)
        self.stdout.write(self.style.SUCCESS(f'Added {u} units and {c} categories.'))
