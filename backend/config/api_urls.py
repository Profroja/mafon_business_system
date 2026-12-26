from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.accounts import views as accounts
from apps.common.editlog import EditLogViewSet
from apps.finance import views as finance
from apps.finance.ledger import LedgerView
from apps.inventory import views as inventory
from apps.org import views as org
from apps.sales import views as sales

router = DefaultRouter(trailing_slash=False)
router.register('users', accounts.UserViewSet)
router.register('branches', org.BranchViewSet)
router.register('categories', org.CategoryViewSet)
router.register('units', org.UnitViewSet)
router.register('suppliers', inventory.SupplierViewSet)
router.register('products', inventory.ProductViewSet)
router.register('stock', inventory.StockLevelViewSet)
router.register('stock-receipts', inventory.StockReceiptViewSet)
router.register('transfers', inventory.TransferViewSet)
router.register('stock-counts', inventory.StockCountViewSet)
router.register('customers', sales.CustomerViewSet)
router.register('sales', sales.SaleViewSet)
router.register('debt-payments', sales.DebtPaymentViewSet)
router.register('expenses', finance.ExpenseViewSet)
router.register('money-transactions', finance.MoneyTransactionViewSet)
router.register('closings', finance.DailyClosingViewSet)
router.register('remittances', finance.RemittanceViewSet)
router.register('edit-logs', EditLogViewSet)

urlpatterns = [
    path('auth/csrf', accounts.CsrfView.as_view()),
    path('auth/login', accounts.LoginView.as_view()),
    path('auth/logout', accounts.LogoutView.as_view()),
    path('auth/me', accounts.MeView.as_view()),
    path('auth/password', accounts.PasswordView.as_view()),
    path('settings', org.CompanySettingsView.as_view()),
    path('brand', org.BrandView.as_view()),
    path('ledger', LedgerView.as_view()),
    path('', include(router.urls)),
]
