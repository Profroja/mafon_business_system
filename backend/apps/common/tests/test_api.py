"""End-to-end API tests: login, permissions, branch scoping, stock flows, closing locks."""

from decimal import Decimal

from django.utils import timezone
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.inventory.models import Product, StockLevel, StockMovement
from apps.org.models import Branch, Category, Unit

PW = 'Str0ng-pass-9x'


class Base(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.main = Branch.objects.create(code='MWZ', name='Mwanza', type='main', location='Pamba', region='Mwanza')
        cls.b1 = Branch.objects.create(code='DOM', name='Dodoma', location='Majengo', region='Dodoma')
        cls.b2 = Branch.objects.create(code='SGD', name='Singida', location='Mjini', region='Singida')
        mk = lambda u, role, branch=None: User.objects.create_user(u, f'{u}@x.tz', PW, name=u.title(), role=role, branch=branch)
        cls.admin = mk('admin', 'admin')
        cls.acc = mk('acc', 'accountant')
        cls.aud = mk('aud', 'auditor')
        cls.mgr1 = mk('mgr1', 'branch_manager', cls.b1)
        cls.sales1 = mk('sales1', 'sales', cls.b1)
        cls.store1 = mk('store1', 'storekeeper', cls.b1)
        cls.sales2 = mk('sales2', 'sales', cls.b2)
        cls.mgr2 = mk('mgr2', 'branch_manager', cls.b2)
        cls.cat = Category.objects.create(name_sw='Bati', name_en='Roofing')
        cls.unit = Unit.objects.create(name_sw='Kipande', name_en='Piece')
        cls.prod = Product.objects.create(sku='BAT-001', name='Bati Geji 28', category=cls.cat, unit=cls.unit, buy_price=20000, sell_price=28000, min_stock=5)
        StockLevel.objects.create(product=cls.prod, branch=cls.main, qty=100)
        StockLevel.objects.create(product=cls.prod, branch=cls.b1, qty=10)

    def client_for(self, user):
        c = APIClient()
        c.force_authenticate(user)
        return c

    def qty(self, branch):
        return StockLevel.objects.get(product=self.prod, branch=branch).qty


class AuthTests(Base):
    def test_login_logout_me(self):
        c = APIClient(enforce_csrf_checks=True)
        c.get('/api/auth/csrf')
        token = c.cookies['csrftoken'].value
        r = c.post('/api/auth/login', {'username': 'SALES1', 'password': PW}, format='json', HTTP_X_CSRFTOKEN=token)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['branchId'], str(self.b1.pk))  # camelCase + string ids
        self.assertEqual(c.get('/api/auth/me').json()['username'], 'sales1')

    def test_wrong_password_and_blocked(self):
        c = APIClient()
        r = c.post('/api/auth/login', {'username': 'sales1', 'password': 'nope'}, format='json')
        self.assertEqual(r.json()['code'], 'invalid_credentials')
        self.sales2.is_active = False
        self.sales2.save()
        r = c.post('/api/auth/login', {'username': 'sales2', 'password': PW}, format='json')
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json()['code'], 'blocked')

    def test_login_requires_csrf(self):
        c = APIClient(enforce_csrf_checks=True)
        r = c.post('/api/auth/login', {'username': 'sales1', 'password': PW}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_anonymous_blocked(self):
        self.assertEqual(APIClient().get('/api/products').status_code, 403)


class PermissionTests(Base):
    def test_auditor_read_only(self):
        c = self.client_for(self.aud)
        self.assertEqual(c.get('/api/sales').status_code, 200)
        r = c.post('/api/expenses', {'paidFrom': 'takings', 'date': '2026-01-01T10:00:00Z', 'purpose': 'Taka collection', 'amount': 10000, 'branchId': str(self.b1.pk), 'payee': 'X'}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_accountant_writes_finance_only(self):
        c = self.client_for(self.acc)
        r = c.post('/api/expenses', {'paidFrom': 'takings', 'date': '2026-01-01T10:00:00Z', 'purpose': 'Taka collection', 'amount': 10000, 'branchId': str(self.b1.pk), 'payee': 'X'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        r = c.post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 1}]}, format='json')
        self.assertEqual(r.status_code, 403)

    def test_sales_records_expense_pending_until_manager_approves(self):
        now = timezone.now().isoformat()
        c = self.client_for(self.sales1)
        r = c.post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': '  Fuel  for delivery ', 'amount': 15000, 'branchId': str(self.b1.pk), 'payee': 'Puma'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        e = r.json()
        self.assertEqual((e['status'], e['purpose']), ('pending', 'Fuel for delivery'))
        # sales cannot approve, nor record for another branch
        self.assertEqual(c.post(f"/api/expenses/{e['id']}/status", {'status': 'approved'}, format='json').status_code, 403)
        self.assertEqual(c.post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Fuel', 'amount': 1, 'branchId': str(self.b2.pk), 'payee': 'X'}, format='json').status_code, 403)
        # the branch manager approves it
        r = self.client_for(self.mgr1).post(f"/api/expenses/{e['id']}/status", {'status': 'approved'}, format='json')
        self.assertEqual(r.json()['status'], 'approved')

    def test_manager_expense_approved_at_once_and_payee_optional(self):
        now = timezone.now().isoformat()
        for user in (self.mgr1, self.admin, self.acc):
            r = self.client_for(user).post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Taka collection', 'amount': 5000, 'branchId': str(self.b1.pk)}, format='json')
            self.assertEqual(r.status_code, 201, r.content)
            self.assertEqual((r.json()['status'], r.json()['payee']), ('approved', ''))
        # sales still waits for approval, also without a payee
        r = self.client_for(self.sales1).post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Fuel', 'amount': 5000, 'branchId': str(self.b1.pk)}, format='json')
        self.assertEqual(r.json()['status'], 'pending')

    def test_custom_permissions_give_the_work_whatever_the_role(self):
        add = {'productId': str(self.prod.pk), 'branchId': str(self.b1.pk), 'qty': 5}
        day = {'branchId': str(self.b1.pk), 'day': timezone.localdate().isoformat()}
        seller, keeper = User.objects.create_user('s9', 's9@x.tz', PW, name='S9', role='sales', branch=self.b1), User.objects.create_user('k9', 'k9@x.tz', PW, name='K9', role='storekeeper', branch=self.b1)
        self.assertEqual(self.client_for(seller).post('/api/stock/add', add, format='json').status_code, 403)  # role default: no stock work
        self.assertEqual(self.client_for(keeper).post('/api/closings', day, format='json').status_code, 403)
        seller.permissions = ['dashboard', 'pos', 'inventory', 'transfers']
        seller.save()
        keeper.permissions = ['dashboard', 'inventory', 'closing']
        keeper.save()
        r = self.client_for(seller).post('/api/stock/add', add, format='json')
        self.assertIn(r.status_code, (200, 201), r.content)
        r = self.client_for(keeper).post('/api/closings', day, format='json')
        self.assertEqual(r.status_code, 201, r.content)

    def test_accountant_rejects_closing_and_gm_settles_it(self):
        day = timezone.localdate().isoformat()
        cid = self.client_for(self.mgr1).post('/api/closings', {'branchId': str(self.b1.pk), 'day': day}, format='json').json()['id']
        acc, gm = self.client_for(self.acc), self.client_for(self.admin)
        png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        # only the accountant rejects, and must give a reason
        self.assertEqual(self.client_for(self.mgr1).post(f'/api/closings/{cid}/reject', {'reason': 'Pesa pungufu'}, format='json').status_code, 403)
        self.assertEqual(acc.post(f'/api/closings/{cid}/reject', {'reason': ' '}, format='json').status_code, 400)
        r = acc.post(f'/api/closings/{cid}/reject', {'reason': 'Slip ya benki haionyeshi kiasi', 'evidenceFile': png}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['status'], 'rejected')
        self.assertTrue(r.json()['rejectEvidenceUrl'])
        # it can no longer be confirmed; only the General Manager settles it, with a note
        self.assertEqual(acc.post(f'/api/closings/{cid}/verify').status_code, 400)
        self.assertEqual(acc.post(f'/api/closings/{cid}/resolve', {'note': 'Nimeongea na tawi'}, format='json').status_code, 403)
        self.assertEqual(gm.post(f'/api/closings/{cid}/resolve', {'note': ''}, format='json').status_code, 400)
        r = gm.post(f'/api/closings/{cid}/resolve', {'note': 'Tawi limeleta slip sahihi'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['status'], r.json()['resolveNote']), ('resolved', 'Tawi limeleta slip sahihi'))
        self.assertEqual(gm.post(f'/api/closings/{cid}/resolve', {'note': 'tena tena'}, format='json').status_code, 400)

    def test_main_store_does_not_sell_when_turned_off(self):
        from apps.org.models import CompanySettings
        gm = self.client_for(self.admin)
        seller = self.client_for(User.objects.create_user('salesm', 'salesm@x.tz', PW, name='Salesm', role='sales', branch=self.main))
        line = [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}]
        body = {'items': line, 'paymentMethod': 'cash', 'status': 'completed'}
        self.assertEqual(gm.patch('/api/settings', {'mainStoreSells': False}, format='json').status_code, 200)
        self.assertFalse(CompanySettings.get().main_store_sells)
        r = seller.post('/api/sales', body, format='json')
        self.assertEqual((r.status_code, r.json()['code']), (400, 'main_store_no_sales'))
        self.assertEqual(gm.patch('/api/settings', {'mainStoreSells': True}, format='json').status_code, 200)
        r = seller.post('/api/sales', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)

    def test_credit_sale_approval_payments_and_money(self):
        from apps.sales.models import Customer
        cust = Customer.objects.create(name='Kampuni ya Tenda', phone='0700', branch=self.b1)
        s1, acc, gm, mgr = self.client_for(self.sales1), self.client_for(self.acc), self.client_for(self.admin), self.client_for(self.mgr1)
        due = (timezone.localdate() + timezone.timedelta(days=30)).isoformat()
        line = [{'productId': str(self.prod.pk), 'qty': 3, 'price': 28000}]
        # customer and due date are required
        self.assertEqual(s1.post('/api/sales', {'items': line, 'paymentMethod': 'credit', 'status': 'completed', 'dueDate': due}, format='json').status_code, 400)
        self.assertEqual(s1.post('/api/sales', {'items': line, 'paymentMethod': 'credit', 'status': 'completed', 'customerId': str(cust.pk)}, format='json').status_code, 400)
        r = s1.post('/api/sales', {'items': line, 'paymentMethod': 'credit', 'status': 'completed', 'customerId': str(cust.pk), 'dueDate': due, 'creditNote': 'Tenda LPO-77'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        sid = r.json()['id']
        self.assertEqual(r.json()['status'], 'credit_acc')
        self.assertEqual(self.qty(self.b1), 10)  # nothing leaves yet
        # accountant first, then the General Manager
        self.assertEqual(gm.post(f'/api/sales/{sid}/credit', {'decision': 'approve'}, format='json').status_code, 403)
        self.assertEqual(acc.post(f'/api/sales/{sid}/credit', {'decision': 'approve'}, format='json').json()['status'], 'credit_gm')
        self.assertEqual(acc.post(f'/api/sales/{sid}/credit', {'decision': 'approve'}, format='json').status_code, 403)
        r = gm.post(f'/api/sales/{sid}/credit', {'decision': 'approve'}, format='json')
        self.assertEqual((r.json()['status'], r.json()['paid']), ('completed', 0))
        self.assertEqual(self.qty(self.b1), 7)
        # counted as a sale today, but no cash
        from apps.finance.services import day_money
        m = day_money(self.b1, timezone.localdate())
        self.assertEqual((m['total'], m['credit'], m['cash_on_hand']), (84000, 84000, 0))
        # payments: cash at the shop joins today's cash; bank needs the slip; cannot pay more than owed
        png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        self.assertEqual(s1.post('/api/debt-payments', {'saleId': sid, 'amount': 30000, 'method': 'cash'}, format='json').status_code, 201)
        self.assertEqual(acc.post('/api/debt-payments', {'saleId': sid, 'amount': 20000, 'method': 'bank'}, format='json').status_code, 400)
        r = acc.post('/api/debt-payments', {'saleId': sid, 'amount': 20000, 'method': 'bank', 'reference': 'CRDB-9', 'receiptFile': png}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(acc.post('/api/debt-payments', {'saleId': sid, 'amount': 40000, 'method': 'mobile', 'receiptFile': png}, format='json').json()['code'], 'debt_overpaid')
        self.assertEqual(self.client_for(self.sales2).post('/api/debt-payments', {'saleId': sid, 'amount': 1000, 'method': 'cash'}, format='json').status_code, 403)
        m = day_money(self.b1, timezone.localdate())
        self.assertEqual((m['debt_cash'], m['cash_on_hand']), (30000, 30000))
        self.assertEqual(gm.get(f'/api/sales/{sid}').json()['paid'], 50000)
        # ledger: no money for the credit sale itself, payments land on the till and the bank
        led = gm.get('/api/ledger').json()
        kinds = sorted((e['kind'], e['account'], e['amountIn']) for e in led['entries'] if e['kind'].startswith('debt') or (e['kind'] == 'sale' and e['ref'].startswith('DOM')))
        self.assertEqual(kinds, [('debt_payment', 'bank', 20000), ('debt_payment', 'till', 30000)])
        # a credit sale with payments cannot be deleted; the GM deletes a payment with a reason
        self.assertEqual(mgr.post(f'/api/sales/{sid}/delete', {'reason': 'Kosa la kuingiza'}, format='json').json()['code'], 'debt_has_payments')
        self.assertEqual(gm.post(f"/api/debt-payments/{r.json()['id']}/delete", {'reason': 'Imerudiwa kwa kosa'}, format='json').status_code, 204)
        self.assertEqual(gm.get(f'/api/sales/{sid}').json()['paid'], 30000)
        # a rejected credit sale moves no stock
        r2 = s1.post('/api/sales', {'items': line, 'paymentMethod': 'credit', 'status': 'completed', 'customerId': str(cust.pk), 'dueDate': due}, format='json').json()
        self.assertEqual(acc.post(f"/api/sales/{r2['id']}/credit", {'decision': 'reject', 'reason': ''}, format='json').status_code, 400)
        self.assertEqual(acc.post(f"/api/sales/{r2['id']}/credit", {'decision': 'reject', 'reason': 'Deni la zamani halijalipwa'}, format='json').json()['status'], 'rejected')
        self.assertEqual(self.qty(self.b1), 7)

    def test_general_manager_only_oversees(self):
        g = self.client_for(self.admin)
        r = g.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'branchId': str(self.b1.pk), 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 403, r.content)
        day = timezone.localdate().isoformat()
        self.assertEqual(g.post('/api/closings', {'branchId': str(self.b1.pk), 'day': day}, format='json').status_code, 403)
        # the branch closes; only the accountant reviews
        r = self.client_for(self.mgr1).post('/api/closings', {'branchId': str(self.b1.pk), 'day': day}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        cid = r.json()['id']
        self.assertEqual(g.post(f'/api/closings/{cid}/verify').status_code, 403)
        self.assertEqual(self.client_for(self.acc).post(f'/api/closings/{cid}/verify').json()['status'], 'verified')
        # the General Manager can still see everything
        self.assertEqual(g.get('/api/sales').status_code, 200)
        self.assertEqual(g.get('/api/closings').status_code, 200)

    def test_managers_delete_expenses(self):
        now = timezone.now().isoformat()
        mk = lambda u: self.client_for(u).post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Fuel', 'amount': 5000, 'branchId': str(self.b1.pk), 'payee': 'Puma'}, format='json').json()
        e1, e2 = mk(self.sales1), mk(self.sales1)
        rm = lambda u, e: self.client_for(u).post(f"/api/expenses/{e['id']}/delete", {'reason': 'Imerudiwa'}, format='json')
        # sales, accountant and auditor cannot delete
        for u in (self.sales1, self.acc, self.aud):
            self.assertEqual(rm(u, e1).status_code, 403, u.role)
        # a manager of another branch cannot even see it
        self.assertEqual(rm(self.mgr2, e1).status_code, 404)
        self.assertEqual(rm(self.mgr1, e1).status_code, 204)
        self.assertEqual(rm(self.admin, e2).status_code, 204)
        from apps.finance.models import DailyClosing, Expense
        self.assertFalse(Expense.objects.exists())
        # even after the day is closed it can be deleted (with a reason), and the closing is brought up to date
        e3 = mk(self.mgr1)
        r = self.client_for(self.mgr1).post('/api/closings', {'branchId': str(self.b1.pk), 'day': timezone.localdate().isoformat()}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['expenseTotal'], 5000)
        self.assertEqual(rm(self.admin, e3).status_code, 204)
        self.assertEqual(DailyClosing.objects.get().expense_total, 0)

    def test_expense_purpose_required(self):
        r = self.client_for(self.mgr1).post('/api/expenses', {'paidFrom': 'takings', 'date': timezone.now().isoformat(), 'purpose': ' ', 'amount': 100, 'branchId': str(self.b1.pk), 'payee': 'X'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('purpose', r.content.decode())

    def test_branch_scoping(self):
        self.client_for(self.sales2).post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'status': 'draft'}, format='json')
        self.assertEqual(len(self.client_for(self.sales1).get('/api/sales').json()), 0)
        self.assertEqual(len(self.client_for(self.admin).get('/api/sales').json()), 1)

    def test_sales_cannot_see_costs_or_users_details(self):
        p = self.client_for(self.sales1).get('/api/products').json()[0]
        self.assertEqual(p['buyPrice'], 0)
        u = self.client_for(self.sales1).get('/api/users').json()[0]
        self.assertNotIn('email', u)

    def test_custom_permissions(self):
        self.sales1.permissions = ['dashboard', 'inventory', 'stockIn']
        self.sales1.save()
        c = self.client_for(self.sales1)
        self.assertEqual(c.get('/api/sales').status_code, 200)  # dashboard still reads its own branch sales
        self.assertEqual(c.post('/api/sales', {'items': [], 'status': 'draft'}, format='json').status_code, 403)

    def test_only_admin_manages_users(self):
        data = {'name': 'New', 'username': 'newone', 'email': 'n@x.tz', 'role': 'sales', 'branchId': str(self.b1.pk), 'password': PW}
        self.assertEqual(self.client_for(self.mgr1).post('/api/users', data, format='json').status_code, 403)
        r = self.client_for(self.admin).post('/api/users', data, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(User.objects.get(username='newone').check_password(PW))


class StockFlowTests(Base):
    def test_sale_reduces_stock_and_refuses_overselling(self):
        c = self.client_for(self.sales1)
        r = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 3, 'price': 27000}], 'discount': 1000, 'paymentMethod': 'mpesa', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual(body['total'], 80000)
        self.assertTrue(body['receiptNo'].startswith('DOM-'))
        self.assertEqual(self.qty(self.b1), Decimal('7'))
        r = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 50, 'price': 27000}], 'status': 'completed'}, format='json')
        self.assertEqual(r.json()['code'], 'insufficient_stock')
        self.assertEqual(self.qty(self.b1), Decimal('7'))

    def test_sale_keeps_receipt_photo(self):
        import base64, tempfile
        from django.test import override_settings
        png = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'0' * 64).decode()
        with tempfile.TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            c = self.client_for(self.sales1)
            r = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'paymentMethod': 'mpesa', 'status': 'completed', 'attachmentFile': png}, format='json')
            self.assertEqual(r.status_code, 201, r.content)
            self.assertTrue(r.json()['attachmentUrl'].startswith('/media/sale-receipts/'))
            self.assertNotIn('attachmentFile', r.json())
            plain = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'status': 'completed'}, format='json').json()
            self.assertIsNone(plain['attachmentUrl'])
            bad = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'status': 'completed', 'attachmentFile': 'data:text/html;base64,PGI+'}, format='json')
            self.assertEqual(bad.status_code, 400)

    def test_cancel_returns_stock(self):
        sale = self.client_for(self.sales1).post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 2, 'price': 28000}], 'status': 'completed'}, format='json').json()
        self.assertEqual(self.client_for(self.sales1).post(f"/api/sales/{sale['id']}/delete", {'reason': 'Mteja amerudisha'}, format='json').status_code, 403)
        r = self.client_for(self.mgr1).post(f"/api/sales/{sale['id']}/delete", {'reason': 'Mteja amerudisha'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.qty(self.b1), Decimal('10'))

    def test_receipt_from_main_moves_stock(self):
        r = self.client_for(self.store1).post('/api/stock-receipts', {
            'date': '2026-01-05T09:00:00Z', 'source': 'main', 'branchId': str(self.b1.pk), 'invoiceNo': 'DN-1',
            'items': [{'productId': str(self.prod.pk), 'qty': 20, 'price': 20000}],
        }, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(self.qty(self.b1), Decimal('30'))
        self.assertEqual(self.qty(self.main), Decimal('80'))
        self.assertEqual(StockMovement.objects.filter(ref=r.json()['code']).count(), 2)

    def test_transfer_lifecycle(self):
        c = self.client_for(self.mgr1)
        tr = c.post('/api/transfers', {'fromBranchId': str(self.b1.pk), 'toBranchId': str(self.b2.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 4}]}, format='json').json()
        self.assertEqual(tr['status'], 'pending')
        url = f"/api/transfers/{tr['id']}/status"
        # only the General Manager approves & ships
        for who in (self.mgr1, self.store1):
            self.assertEqual(self.client_for(who).post(url, {'status': 'shipped'}, format='json').status_code, 403)
        r = self.client_for(self.admin).post(url, {'status': 'shipped'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(self.qty(self.b1), Decimal('6'))
        # the sending branch cannot confirm; the receiving branch manager can
        self.assertEqual(self.client_for(self.mgr1).post(url, {'status': 'received'}, format='json').status_code, 403)
        r = self.client_for(self.mgr2).post(url, {'status': 'received'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual([h['status'] for h in r.json()['history']], ['pending', 'shipped', 'received'])
        self.assertEqual(self.qty(self.b2), Decimal('4'))

    def test_general_manager_transfer_ships_at_once(self):
        tr = self.client_for(self.admin).post('/api/transfers', {'fromBranchId': str(self.b1.pk), 'toBranchId': str(self.b2.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 3}]}, format='json').json()
        self.assertEqual(tr['status'], 'shipped')
        self.assertEqual(self.qty(self.b1), Decimal('7'))


class ClosingTests(Base):
    def test_close_day_snapshots_and_locks(self):
        c = self.client_for(self.sales1)
        c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 2, 'price': 28000}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'paymentMethod': 'mpesa', 'status': 'completed'}, format='json')
        from django.utils import timezone

        now = timezone.now().isoformat()
        m = self.client_for(self.mgr1)
        taka = c.post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Taka collection', 'amount': 10000, 'branchId': str(self.b1.pk), 'payee': 'Taka'}, format='json').json()
        rent = c.post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Rent for December', 'amount': 5000, 'branchId': str(self.b1.pk), 'payee': 'Owner'}, format='json').json()
        fuel = c.post('/api/expenses', {'paidFrom': 'takings', 'date': now, 'purpose': 'Fuel', 'amount': 7000, 'branchId': str(self.b1.pk), 'payee': 'Puma'}, format='json').json()
        day = timezone.localdate().isoformat()
        # Pending expenses are not counted, and the day cannot close while any are pending
        from apps.finance.services import day_money
        self.assertEqual(day_money(self.b1, timezone.localdate())['expense_total'], 0)
        r = c.post('/api/closings', {'branchId': str(self.b1.pk), 'day': day, 'remarks': 'sawa'}, format='json')
        self.assertEqual((r.status_code, r.json()['code']), (400, 'pending_expenses'), r.content)
        self.assertEqual(r.json()['params'], {'n': 3})
        for e, s in ((taka, 'approved'), (rent, 'approved'), (fuel, 'rejected')):
            self.assertEqual(m.post(f"/api/expenses/{e['id']}/status", {'status': s}, format='json').status_code, 200)
        r = c.post('/api/closings', {'branchId': str(self.b1.pk), 'day': day, 'remarks': 'sawa'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body['total'], body['expenseTotal'], body['lipaNamba'], body['cashOnHand']), (84000, 15000, 28000, 41000))
        r = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'status': 'completed'}, format='json')
        self.assertEqual(r.json()['code'], 'day_closed')
        self.assertEqual(c.post(f"/api/closings/{body['id']}/verify").status_code, 403)
        r = self.client_for(self.acc).post(f"/api/closings/{body['id']}/verify")
        self.assertEqual(r.json()['status'], 'verified')


class CashCustodyTests(Base):
    """Closing says where the day's cash went (bank with slip, or the safe); cash leaves the safe later with a receipt."""

    def setUp(self):
        import base64, tempfile
        from django.test import override_settings

        self._media = tempfile.TemporaryDirectory()
        self._ovr = override_settings(MEDIA_ROOT=self._media.name)
        self._ovr.enable()
        self.png = 'data:image/png;base64,' + base64.b64encode(b'\x89PNG\r\n\x1a\n' + b'0' * 64).decode()

    def tearDown(self):
        self._ovr.disable()
        self._media.cleanup()

    def close_with_cash(self, **extra):
        from django.utils import timezone

        c = self.client_for(self.sales1)
        if not hasattr(self, '_sold'):  # one cash sale of 84,000 for the day
            c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 3, 'price': 28000}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
            self._sold = True
        return c.post('/api/closings', {'branchId': str(self.b1.pk), 'day': timezone.localdate().isoformat(), **extra}, format='json')

    def test_deposit_needs_slip_and_cannot_exceed_cash(self):
        r = self.close_with_cash(deposited=50000)
        self.assertEqual(r.status_code, 400)
        self.assertIn('depositSlipFile', r.json()['fields'])
        r = self.close_with_cash(deposited=90000, depositSlipFile=self.png)
        self.assertEqual(r.status_code, 400)
        self.assertIn('deposited', r.json()['fields'])
        r = self.close_with_cash(deposited=50000, depositSlipFile=self.png, depositReference='CRDB-1')
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual((body['cashOnHand'], body['deposited'], body['keptInSafe']), (84000, 50000, 34000))
        self.assertTrue(body['depositSlipUrl'].startswith('/media/deposit-slips/'))

    def test_cash_out_of_safe(self):
        from django.utils import timezone

        self.assertEqual(self.close_with_cash().json()['keptInSafe'], 84000)  # all of it into the safe
        m = self.client_for(self.mgr1)
        base = {'date': timezone.now().isoformat(), 'branchId': str(self.b1.pk), 'channel': 'bank', 'recipient': 'CRDB – Akaunti ya Kampuni', 'reference': 'SLIP-9'}
        r = m.post('/api/remittances', {**base, 'amount': 30000}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('receiptFile', r.json()['fields'])
        r = m.post('/api/remittances', {**base, 'amount': 30000, 'receiptFile': self.png}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()['receiptUrl'].startswith('/media/cash-out/'))
        r = m.post('/api/remittances', {**base, 'channel': 'other', 'recipient': 'Malipo ya fundi', 'amount': 60000, 'receiptFile': self.png}, format='json')
        self.assertEqual((r.status_code, r.json()['code']), (400, 'safe_short'))
        self.assertEqual(r.json()['params']['available'], 54000)
        r = m.post('/api/remittances', {**base, 'channel': 'other', 'recipient': 'Malipo ya fundi', 'amount': 54000, 'receiptFile': self.png}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        from apps.finance.services import safe_balance
        self.assertEqual(safe_balance(self.b1), 0)
        # Auditor and accountant see it; the auditor cannot record; other branches cannot
        self.assertEqual(len(self.client_for(self.aud).get('/api/remittances').json()), 2)
        self.assertEqual(len(self.client_for(self.acc).get('/api/remittances').json()), 2)
        self.assertEqual(self.client_for(self.aud).post('/api/remittances', {**base, 'amount': 1, 'receiptFile': self.png}, format='json').status_code, 403)
        self.assertEqual(len(self.client_for(self.mgr2).get('/api/remittances').json()), 0)


class EndpointSmokeTests(Base):
    """Every list endpoint must answer for every role (200, or 403 when the page is not theirs) — never 500."""

    ENDPOINTS = ['/api/settings', '/api/branches', '/api/users', '/api/categories', '/api/units', '/api/suppliers', '/api/products',
                 '/api/stock', '/api/stock-receipts', '/api/transfers', '/api/stock-counts', '/api/customers', '/api/sales',
                 '/api/expenses', '/api/closings', '/api/remittances']

    def test_all_lists_for_all_roles(self):
        for user in [self.admin, self.acc, self.aud, self.mgr1, self.sales1, self.store1]:
            c = self.client_for(user)
            for url in self.ENDPOINTS:
                with self.subTest(user=user.username, url=url):
                    self.assertIn(c.get(url).status_code, (200, 403))
        self.assertEqual(self.client_for(self.admin).get('/api/categories').json()[0]['name'], {'sw': 'Bati', 'en': 'Roofing'})

    def test_category_and_unit_create_delete(self):
        c = self.client_for(self.admin)
        r = c.post('/api/units', {'name': {'sw': 'Roli', 'en': ''}}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['name'], {'sw': 'Roli', 'en': 'Roli'})
        self.assertEqual(c.delete(f"/api/units/{r.json()['id']}").status_code, 204)
        r = c.delete(f'/api/categories/{self.cat.pk}')  # used by a product
        self.assertEqual(r.json()['code'], 'in_use')
        self.assertEqual(self.client_for(self.aud).post('/api/units', {'name': {'sw': 'X'}}, format='json').status_code, 403)


class ValidationErrorTests(Base):
    def test_weak_password_reported_on_password_field_with_codes(self):
        c = self.client_for(self.admin)
        r = c.post('/api/users', {'name': 'Asha Juma', 'username': 'asha', 'email': 'asha@x.tz', 'role': 'sales', 'branchId': str(self.b1.pk), 'password': '12345678'}, format='json')
        self.assertEqual(r.status_code, 400)
        body = r.json()
        self.assertEqual(body['code'], 'validation')
        self.assertIn('password', body['fields'])
        self.assertIn('password_too_common', body['codes']['password'])
        self.assertIn('password_entirely_numeric', body['codes']['password'])

    def test_password_too_similar_to_new_username(self):
        r = self.client_for(self.admin).post('/api/users', {'name': 'X', 'username': 'mwakalinga', 'email': 'm@x.tz', 'role': 'sales', 'branchId': str(self.b1.pk), 'password': 'mwakalinga1'}, format='json')
        self.assertIn('password_too_similar', r.json()['codes']['password'])

    def test_duplicate_username_has_unique_code(self):
        r = self.client_for(self.admin).post('/api/users', {'name': 'X', 'username': 'sales1', 'email': 'new@x.tz', 'role': 'sales', 'branchId': str(self.b1.pk), 'password': 'Kariakoo#2026'}, format='json')
        self.assertEqual(r.json()['codes']['username'], ['unique'])


class OptionalEmailTests(Base):
    def new(self, username, email, password='Kariakoo#2026'):
        return self.client_for(self.admin).post(
            '/api/users', {'name': 'X', 'username': username, 'email': email, 'role': 'sales', 'branchId': str(self.b1.pk), 'password': password}, format='json'
        )

    def test_email_may_be_blank_or_shared(self):
        self.assertEqual(self.new('noemail1', '').status_code, 201)
        self.assertEqual(self.new('noemail2', '').status_code, 201)  # two blank emails
        self.assertEqual(self.new('shared1', 'tawi@x.tz').status_code, 201)
        self.assertEqual(self.new('shared2', 'TAWI@x.tz').status_code, 201)  # same email
        r = self.client_for(self.admin).post('/api/users', {'name': 'X', 'username': 'nokey', 'role': 'sales', 'branchId': str(self.b1.pk), 'password': 'Kariakoo#2026'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)  # no email at all

    def test_login_with_shared_email_picks_the_matching_password(self):
        self.new('shared1', 'tawi@x.tz', 'Kariakoo#2026')
        self.new('shared2', 'tawi@x.tz', 'Mwanza#Lake77')
        c = APIClient()
        r = c.post('/api/auth/login', {'username': 'tawi@x.tz', 'password': 'Mwanza#Lake77'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['username'], 'shared2')
        self.assertEqual(APIClient().post('/api/auth/login', {'username': 'tawi@x.tz', 'password': 'wrong-one'}, format='json').status_code, 400)


class ProductCodeAndUnitTests(Base):
    def product(self, user, **extra):
        data = {'name': 'Nondo 12mm', 'categoryId': str(self.cat.pk), 'unitId': str(self.unit.pk), 'buyPrice': 20000, 'sellPrice': 25000, 'minStock': 3, **extra}
        return self.client_for(user).post('/api/products', data, format='json')

    def test_product_gets_a_code_when_none_is_given(self):
        a, b = self.product(self.admin), self.product(self.admin, name='Nondo 16mm')
        self.assertEqual(a.status_code, 201, a.content)
        self.assertEqual(a.json()['sku'], 'P-0001')
        self.assertEqual(b.json()['sku'], 'P-0002')
        # editing without a code keeps the one it has
        r = self.client_for(self.admin).patch(f"/api/products/{a.json()['id']}", {'name': 'Nondo 12mm (12 m)', 'sku': ''}, format='json')
        self.assertEqual(r.json()['sku'], 'P-0001')

    def test_storekeeper_can_add_a_missing_unit_but_not_change_units(self):
        c = self.client_for(self.store1)
        r = c.post('/api/units', {'name': {'sw': 'Roli', 'en': 'Roll'}}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(c.post('/api/units', {'name': {'sw': 'roli', 'en': ''}}, format='json').status_code, 400)  # already there
        self.assertEqual(c.patch(f"/api/units/{r.json()['id']}", {'name': {'sw': 'Roll', 'en': 'Roll'}}, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.sales1).post('/api/units', {'name': {'sw': 'Debe', 'en': 'Tin'}}, format='json').status_code, 403)


class TransferReservationTests(Base):
    def ask(self, qty):
        return self.client_for(self.mgr1).post(
            '/api/transfers', {'fromBranchId': str(self.b1.pk), 'toBranchId': str(self.b2.pk), 'items': [{'productId': str(self.prod.pk), 'qty': qty}]}, format='json'
        )

    def test_stock_in_transfers_awaiting_approval_is_not_offered_again(self):
        self.assertEqual(self.ask(6).status_code, 201)  # Dodoma has 10; 6 now wait for approval
        r = self.ask(5)
        self.assertEqual(r.status_code, 400, r.content)
        self.assertIn('exceeds_available', r.json()['codes']['qty'])
        self.assertEqual(self.ask(4).status_code, 201)  # exactly what is left


class AddQuantityTests(Base):
    def row(self, user, branch):
        rows = self.client_for(user).get('/api/stock').json()
        rows = rows['results'] if isinstance(rows, dict) else rows
        return next(x for x in rows if x['branchId'] == str(branch.pk) and x['productId'] == str(self.prod.pk))

    def test_storekeeper_adds_quantity_to_own_store(self):
        r = self.client_for(self.store1).post('/api/stock/add', {'productId': str(self.prod.pk), 'branchId': str(self.b1.pk), 'qty': 15}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(Decimal(r.json()['qty']), Decimal('25'))
        self.assertEqual(self.qty(self.b1), Decimal('25'))

    def test_only_own_branch_and_only_stock_roles(self):
        body = {'productId': str(self.prod.pk), 'branchId': str(self.main.pk), 'qty': 5}
        self.assertEqual(self.client_for(self.store1).post('/api/stock/add', body, format='json').status_code, 403)
        for u in (self.sales1, self.aud, self.acc):
            self.assertEqual(self.client_for(u).post('/api/stock/add', {**body, 'branchId': str(self.b1.pk)}, format='json').status_code, 403, u.username)
        self.assertEqual(self.client_for(self.admin).post('/api/stock/add', body, format='json').status_code, 201)
        self.assertEqual(self.client_for(self.store1).post('/api/stock/add', {**body, 'branchId': str(self.b1.pk), 'qty': 0}, format='json').status_code, 400)

    def test_sold_counts_sales_minus_cancellations(self):
        self.assertEqual(Decimal(self.row(self.mgr1, self.b1)['sold']), 0)
        c = self.client_for(self.sales1)
        c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 3, 'price': 28000}], 'status': 'completed'}, format='json')
        sale = c.post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 2, 'price': 28000}], 'status': 'completed'}, format='json').json()
        self.client_for(self.mgr1).post(f"/api/sales/{sale['id']}/delete", {'reason': 'Mteja amerudisha'}, format='json')
        row = self.row(self.mgr1, self.b1)
        self.assertEqual((Decimal(row['qty']), Decimal(row['sold'])), (Decimal('7'), Decimal('3')))
        self.assertEqual(Decimal(self.row(self.admin, self.main)['sold']), 0)

    def test_transferred_counts_stock_sent_away(self):
        # The General Manager sends 30 from the main store (100) to Dodoma (10); it ships at once
        tr = self.client_for(self.admin).post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 30}]}, format='json').json()
        self.assertEqual(tr['status'], 'shipped')
        main = self.row(self.admin, self.main)
        self.assertEqual((Decimal(main['qty']), Decimal(main['transferred']), Decimal(main['sold'])), (Decimal('70'), Decimal('30'), 0))
        self.client_for(self.mgr1).post(f"/api/transfers/{tr['id']}/status", {'status': 'received'}, format='json')
        dodoma = self.row(self.mgr1, self.b1)
        self.assertEqual((Decimal(dodoma['qty']), Decimal(dodoma['transferred'])), (Decimal('40'), 0))


class EditRecordsTests(Base):
    """General Manager and Supervisors change recorded sales and expenses at any time, with a reason."""

    def sell(self, qty=4):
        r = self.client_for(self.sales1).post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': qty, 'price': 28000}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def edit_body(self, qty, reason='Mteja amerudisha 1'):
        return {'items': [{'productId': str(self.prod.pk), 'qty': qty, 'price': 28000}], 'discount': 0, 'paymentMethod': 'cash', 'reason': reason}

    def test_supervisor_reduces_sale_and_stock_returns(self):
        sale = self.sell(4)
        self.assertEqual(self.qty(self.b1), Decimal('6'))
        url = f"/api/sales/{sale['id']}/edit"
        # a reason is required; sellers, accountants and other branches cannot
        self.assertEqual(self.client_for(self.mgr1).post(url, self.edit_body(3, reason=''), format='json').json()['code'], 'reason_required')
        for u in (self.sales1, self.acc, self.aud):
            self.assertEqual(self.client_for(u).post(url, self.edit_body(3), format='json').status_code, 403, u.username)
        self.assertEqual(self.client_for(self.mgr2).post(url, self.edit_body(3), format='json').status_code, 404)
        r = self.client_for(self.mgr1).post(url, self.edit_body(3), format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['total'], 84000)
        self.assertEqual(self.qty(self.b1), Decimal('7'))
        # more than in stock is refused and nothing changes
        r = self.client_for(self.admin).post(url, self.edit_body(30), format='json')
        self.assertEqual(r.json()['code'], 'insufficient_stock')
        self.assertEqual(self.qty(self.b1), Decimal('7'))
        logs = self.client_for(self.admin).get('/api/edit-logs').json()
        logs = logs['results'] if isinstance(logs, dict) else logs
        self.assertEqual([(x['action'], x['reason'], x['before']['total'], x['after']['total']) for x in logs], [('edit', 'Mteja amerudisha 1', 112000, 84000)])
        # the other branch's supervisor does not see this branch's changes
        other = self.client_for(self.mgr2).get('/api/edit-logs').json()
        self.assertEqual(len(other['results'] if isinstance(other, dict) else other), 0)

    def test_edit_after_closing_updates_the_closing(self):
        sale = self.sell(4)
        day = sale['date'][:10]
        from apps.common.time import local_day
        from django.utils.dateparse import parse_datetime
        day = local_day(parse_datetime(sale['date'])).isoformat()
        r = self.client_for(self.mgr1).post('/api/closings', {'branchId': str(self.b1.pk), 'day': day, 'remarks': ''}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()['total'], 112000)
        self.client_for(self.mgr1).post(f"/api/sales/{sale['id']}/edit", self.edit_body(2), format='json')
        closing = self.client_for(self.mgr1).get(f"/api/closings/{r.json()['id']}").json()
        self.assertEqual((closing['total'], closing['cashOnHand']), (56000, 56000))

    def test_delete_sale_needs_reason_and_returns_stock(self):
        sale = self.sell(4)
        url = f"/api/sales/{sale['id']}/delete"
        self.assertEqual(self.client_for(self.admin).post(url, {}, format='json').json()['code'], 'reason_required')
        r = self.client_for(self.admin).post(url, {'reason': 'Mteja amerudisha vyote'}, format='json')
        self.assertEqual(r.json()['status'], 'cancelled')
        self.assertEqual(self.qty(self.b1), Decimal('10'))
        self.assertEqual(self.client_for(self.admin).post(url, {'reason': 'tena'}, format='json').json()['code'], 'stale')

    def test_edit_and_delete_expense(self):
        e = self.client_for(self.sales1).post('/api/expenses', {'paidFrom': 'takings', 'date': '2026-01-05T09:00:00Z', 'purpose': 'Mafuta', 'amount': 15000, 'branchId': str(self.b1.pk)}, format='json').json()
        self.assertEqual(e['status'], 'pending')
        url = f"/api/expenses/{e['id']}/edit"
        body = {'date': '2026-01-05T09:00:00Z', 'purpose': 'Mafuta ya gari', 'amount': 12000, 'payee': 'Puma', 'note': '', 'reason': 'Kiasi kilikosewa'}
        self.assertEqual(self.client_for(self.sales1).post(url, body, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.mgr1).post(url, {**body, 'reason': ''}, format='json').json()['code'], 'reason_required')
        r = self.client_for(self.mgr1).post(url, body, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['amount'], r.json()['purpose'], r.json()['status']), (12000, 'Mafuta ya gari', 'pending'))
        self.assertEqual(self.client_for(self.admin).delete(f"/api/expenses/{e['id']}").status_code, 405)
        r = self.client_for(self.admin).post(f"/api/expenses/{e['id']}/delete", {'reason': 'Iliandikwa mara mbili'}, format='json')
        self.assertEqual(r.status_code, 204, r.content)
        logs = self.client_for(self.aud).get('/api/edit-logs').json()
        logs = logs['results'] if isinstance(logs, dict) else logs
        self.assertEqual([(x['action'], x['code']) for x in logs], [('delete', e['code']), ('edit', e['code'])])
        self.assertEqual(logs[0]['before']['amount'], 12000)


class PaidFromSafeTests(Base):
    """An expense says where its money came from: the day's cash, or the cash kept in the safe."""

    def test_safe_expense_lowers_the_safe_not_the_days_cash(self):
        from apps.finance.models import DailyClosing
        from apps.finance.services import day_money, safe_balance
        now = timezone.now().isoformat()
        c = self.client_for(self.mgr1)
        # where from is required
        r = c.post('/api/expenses', {'date': now, 'purpose': 'Mafuta', 'amount': 5000, 'branchId': str(self.b1.pk)}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('paid', r.content.decode().lower())
        # the safe is empty: paying from it is refused
        body = {'date': now, 'purpose': 'Mafuta', 'amount': 5000, 'branchId': str(self.b1.pk), 'paidFrom': 'safe'}
        self.assertEqual(c.post('/api/expenses', body, format='json').json()['code'], 'safe_short')
        # yesterday's closing put 40,000 in the safe
        yesterday = timezone.localdate() - timezone.timedelta(days=1)
        DailyClosing.objects.create(branch=self.b1, day=yesterday, total=40000, cash_on_hand=40000, submitted_by=self.mgr1)
        r = c.post('/api/expenses', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['paidFrom'], r.json()['status']), ('safe', 'approved'))
        self.assertEqual(safe_balance(self.b1), 35000)
        self.assertEqual(day_money(self.b1, timezone.localdate())['expense_total'], 0)
        # a cash expense lowers the day's cash as before
        c.post('/api/expenses', {**body, 'paidFrom': 'takings', 'amount': 3000}, format='json')
        self.assertEqual(day_money(self.b1, timezone.localdate())['expense_total'], 3000)
        self.assertEqual(safe_balance(self.b1), 35000)
        # a seller's safe expense waits; approving it checks the safe again
        e = self.client_for(self.sales1).post('/api/expenses', {**body, 'amount': 30000}, format='json').json()
        self.assertEqual(e['status'], 'pending')
        c.post('/api/expenses', {**body, 'amount': 10000}, format='json')  # safe now 25,000
        r = c.post(f"/api/expenses/{e['id']}/status", {'status': 'approved'}, format='json')
        self.assertEqual(r.json()['code'], 'safe_short')


class LedgerTests(Base):
    """The money ledger: every sale, expense, closing and safe payment, with running balances per account."""

    def sell(self, method, qty=1, user=None):
        r = self.client_for(user or self.sales1).post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': qty, 'price': 28000}], 'paymentMethod': method, 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()

    def bal(self, data):
        return {a['account']: a['closing'] for a in data['accounts']}

    def test_ledger_follows_the_money(self):
        from apps.finance.models import DailyClosing
        from apps.finance.services import day_money
        StockLevel.objects.create(product=self.prod, branch=self.b2, qty=5)
        self.sell('cash', 2)  # 56,000 till
        sale = self.sell('cash', 1)  # 28,000 till
        self.sell('bank', 1)  # 28,000 bank
        self.sell('mpesa', 1)  # 28,000 Lipa Namba
        self.sell('cash', 1, user=self.sales2)  # other branch
        m = self.client_for(self.mgr1)
        m.post('/api/expenses', {'date': timezone.now().isoformat(), 'purpose': 'Chai', 'amount': 4000, 'branchId': str(self.b1.pk), 'paidFrom': 'takings'}, format='json')

        # who may open it: managers, accountant, auditor; supervisors only their branch
        for u in (self.sales1, self.store1):
            self.assertEqual(self.client_for(u).get('/api/ledger').status_code, 403, u.username)
        d = m.get('/api/ledger').json()
        self.assertEqual(self.bal(d), {'till': 80000, 'safe': 0, 'bank': 28000, 'mobile': 28000})
        self.assertTrue(all(e['branchId'] == str(self.b1.pk) for e in d['entries']))
        self.assertEqual(self.bal(self.client_for(self.aud).get('/api/ledger').json())['till'], 108000)  # both branches
        self.assertEqual(self.bal(self.client_for(self.acc).get(f'/api/ledger?branch={self.b2.pk}').json())['till'], 28000)

        # running balance on one account
        till = m.get('/api/ledger?account=till').json()
        self.assertEqual([e['balance'] for e in till['entries']], [56000, 84000, 80000])
        self.assertEqual((till['opening'], till['closing']), (0, 80000))

        # closing the day: 30,000 to the bank, the rest to the safe; the till is empty
        DailyClosing.objects.create(branch=self.b1, day=timezone.localdate(), submitted_by=self.mgr1, deposited=30000, **day_money(self.b1, timezone.localdate()))
        d = m.get('/api/ledger').json()
        self.assertEqual(self.bal(d), {'till': 0, 'safe': 50000, 'bank': 58000, 'mobile': 28000})
        self.assertEqual(d['closing'], 136000)  # all four accounts together

        # deleting a sale after closing: the entry stays and a reversal follows; the closing is refreshed
        r = self.client_for(self.mgr1).post(f"/api/sales/{sale['id']}/delete", {'reason': 'Mteja amerudisha'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        till = m.get('/api/ledger?account=till').json()
        self.assertEqual([e['kind'] for e in till['entries']], ['sale', 'sale', 'expense', 'sale_void', 'closing_till'])
        self.assertEqual(self.bal(m.get('/api/ledger').json()), {'till': 0, 'safe': 22000, 'bank': 58000, 'mobile': 28000})

        # an expense paid from the safe, then deleted: out of the safe, then back
        from apps.finance.models import Expense
        e = Expense.objects.create(code='EXP-9001', date=timezone.now(), purpose='Mafuta', amount=2000, branch=self.b1, status='approved', paid_from='safe', recorded_by=self.mgr1)
        self.assertEqual(self.bal(m.get('/api/ledger').json())['safe'], 20000)
        r = m.post(f'/api/expenses/{e.pk}/delete', {'reason': 'Imeandikwa mara mbili'}, format='json')
        self.assertEqual(r.status_code, 204, r.content)
        safe = m.get('/api/ledger?account=safe').json()
        self.assertEqual(sorted(x['kind'] for x in safe['entries']), ['closing_safe', 'expense', 'expense_void'])
        self.assertEqual(safe['closing'], 22000)

        # a period starting tomorrow: everything is in the opening balance
        tomorrow = (timezone.localdate() + timezone.timedelta(days=1)).isoformat()
        d = m.get(f'/api/ledger?from={tomorrow}').json()
        self.assertEqual((d['opening'], d['entries']), (108000, []))


class MoneyTransactionTests(Base):
    """Company money: payroll, purchases, money in, transfers and corrections, with the General Manager's approval."""

    def tx(self, user, **kw):
        body = {'date': timezone.now().isoformat(), 'branchId': str(self.main.pk), 'note': 'Kumbukumbu ya muamala', **kw}
        return self.client_for(user).post('/api/money-transactions', body, format='json')

    def bal(self, user=None):
        d = self.client_for(user or self.admin).get('/api/ledger').json()
        return {a['account']: a['closing'] for a in d['accounts']}

    def test_money_flow_with_approval(self):
        from apps.finance.models import DailyClosing
        # who may record: accountant and General Manager only
        for u in (self.mgr1, self.aud, self.sales1):
            r = self.tx(u, kind='income', category='capital', amount=1000, toAccount='bank')
            self.assertEqual(r.status_code, 403, u.username)
        # money in: counts at once
        r = self.tx(self.acc, kind='income', category='capital', amount=2_000_000, toAccount='bank', payee='Mmiliki')
        self.assertEqual((r.status_code, r.json()['status'], r.json()['code']), (201, 'approved', 'TRX-0001'))
        self.assertEqual(self.bal()['bank'], 2_000_000)
        # the accountant's payroll waits for the General Manager
        pay = self.tx(self.acc, kind='payment', category='payroll', amount=1_500_000, fromAccount='bank', payee='Wafanyakazi wote').json()
        self.assertEqual(pay['status'], 'pending')
        self.assertEqual(self.bal()['bank'], 2_000_000)
        # only the General Manager approves
        self.assertEqual(self.client_for(self.acc).post(f"/api/money-transactions/{pay['id']}/status", {'status': 'approved'}, format='json').status_code, 403)
        r = self.client_for(self.admin).post(f"/api/money-transactions/{pay['id']}/status", {'status': 'approved'}, format='json')
        self.assertEqual(r.json()['status'], 'approved')
        self.assertEqual(self.bal()['bank'], 500_000)
        # cannot pay more than the account holds
        r = self.tx(self.admin, kind='payment', category='purchase', amount=600_000, fromAccount='bank')
        self.assertEqual(r.json()['code'], 'account_short')
        # transfer: bank to a branch safe, total unchanged
        before = self.bal()
        r = self.tx(self.acc, kind='transfer', amount=200_000, fromAccount='bank', toAccount='safe', branchId=str(self.b1.pk))
        self.assertEqual(r.json()['status'], 'approved')
        after = self.bal()
        self.assertEqual((after['bank'], after['safe'], sum(after.values())), (300_000, 200_000, sum(before.values())))
        # the safe money can be spent on an expense now; the supervisor sees their branch's safe
        self.assertEqual(self.bal(self.mgr1)['safe'], 200_000)
        # wrong shapes are refused
        self.assertEqual(self.tx(self.acc, kind='transfer', amount=5, fromAccount='bank', toAccount='bank').status_code, 400)
        self.assertEqual(self.tx(self.acc, kind='payment', category='payroll', amount=5).status_code, 400)
        self.assertEqual(self.tx(self.acc, kind='income', category='capital', amount=5, toAccount='bank', note='').status_code, 400)
        # a correction taking money out waits; one adding money counts
        adj = self.tx(self.acc, kind='adjustment', amount=10_000, fromAccount='bank', note='Makato ya benki kwenye taarifa').json()
        self.assertEqual(adj['status'], 'pending')
        # the accountant may withdraw their own waiting entry; the General Manager deletes approved ones with a reason
        self.assertEqual(self.client_for(self.acc).post(f"/api/money-transactions/{adj['id']}/delete", {'reason': 'Nimekosea kiasi'}, format='json').status_code, 204)
        self.assertEqual(self.client_for(self.acc).post(f"/api/money-transactions/{pay['id']}/delete", {'reason': 'x y z'}, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.admin).post(f"/api/money-transactions/{pay['id']}/delete", {'reason': 'Mishahara imelipwa mara mbili'}, format='json').status_code, 204)
        bank = self.client_for(self.aud).get('/api/ledger?account=bank').json()
        self.assertEqual([e['kind'] for e in bank['entries']], ['money_income', 'money_payment', 'money_transfer', 'money_payment_void'])
        self.assertEqual(bank['closing'], 1_800_000)
        # profit & loss reads approved transactions; the auditor sees them, read-only
        self.assertEqual(len(self.client_for(self.aud).get('/api/money-transactions').json()), 2)
        self.assertEqual(self.tx(self.aud, kind='income', category='loan', amount=1, toAccount='bank').status_code, 403)
        # the supervisor only sees entries for their branch
        self.assertEqual([x['code'] for x in self.client_for(self.mgr1).get('/api/money-transactions').json()], ['TRX-0003'])


class TesterFeedbackTests(Base):
    """Dec 25 feedback: prices by role and branch, transfer receiving, several expenses, split payments, closing comment."""

    def test_price_visibility_and_setting(self):
        p = self.client_for(self.store1).get(f'/api/products/{self.prod.pk}').json()
        self.assertEqual((p['buyPrice'], p['sellPrice']), (0, 0))
        p = self.client_for(self.mgr1).get(f'/api/products/{self.prod.pk}').json()
        self.assertEqual((p['buyPrice'], p['sellPrice']), (0, 28000))
        # storekeeper cannot change prices through the product form; the accountant can through /prices
        self.client_for(self.store1).patch(f'/api/products/{self.prod.pk}', {'sellPrice': 1}, format='json')
        self.prod.refresh_from_db()
        self.assertEqual(self.prod.sell_price, 28000)
        self.assertEqual(self.client_for(self.store1).post(f'/api/products/{self.prod.pk}/prices', {'sellPrice': 1}, format='json').status_code, 403)
        r = self.client_for(self.acc).post(f'/api/products/{self.prod.pk}/prices', {'buyPrice': 21000, 'branchPrices': [{'branchId': str(self.b1.pk), 'price': 30000}]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['branchPrices'], {str(self.b1.pk): 30000})
        h = self.client_for(self.acc).get(f'/api/products/{self.prod.pk}/price-history').json()
        self.assertEqual({(x['kind'], x['newPrice']) for x in h}, {('buy', 21000), ('branch', 30000)})
        self.assertEqual(self.client_for(self.store1).get(f'/api/products/{self.prod.pk}/price-history').status_code, 403)
        self.assertEqual([x['kind'] for x in self.client_for(self.mgr1).get(f'/api/products/{self.prod.pk}/price-history').json()], ['branch'])

    def test_transfer_price_on_approval_and_short_receipt(self):
        c = self.client_for(self.mgr1)
        r = c.post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 10}]}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        tid = r.json()['id']
        r = self.client_for(self.admin).post(f'/api/transfers/{tid}/status', {'status': 'shipped', 'prices': [{'productId': str(self.prod.pk), 'price': 31000}]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        from apps.inventory.models import BranchPrice

        self.assertEqual(BranchPrice.objects.get(product=self.prod, branch=self.b1).price, 31000)
        r = c.post(f'/api/transfers/{tid}/status', {'status': 'received', 'received': [{'productId': str(self.prod.pk), 'qty': 8}]}, format='json')
        self.assertEqual(r.json()['code'], 'short_note_required')
        r = c.post(f'/api/transfers/{tid}/status', {'status': 'received', 'received': [{'productId': str(self.prod.pk), 'qty': 8}], 'note': 'Two broken'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertTrue(r.json()['short'])
        self.assertEqual(self.qty(self.b1), 18)

    def test_transfer_waits_for_price_and_pending_delete(self):
        from apps.inventory.models import Product, StockLevel

        np = Product.objects.create(name='Unpriced', sku='UNP-1', category=self.prod.category, unit=self.prod.unit, sell_price=0, buy_price=0)
        StockLevel.objects.create(product=np, branch=self.main, qty=5)
        c = self.client_for(self.store1)
        self.assertFalse(c.get(f'/api/products/{np.pk}').json()['priced'])
        body = {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(np.pk), 'qty': 1}]}
        self.assertEqual(c.post('/api/transfers', body, format='json').json()['code'], 'not_priced')
        np.sell_price = 5000
        np.save()
        r = c.post('/api/transfers', body, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(c.delete(f"/api/transfers/{r.json()['id']}").status_code, 204)

    def test_manager_edits_quantity_on_approval(self):
        r = self.client_for(self.mgr1).post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 10}]}, format='json')
        tid = r.json()['id']
        before = self.qty(self.main)
        r = self.client_for(self.admin).post(f'/api/transfers/{tid}/status', {'status': 'shipped', 'items': [{'productId': str(self.prod.pk), 'qty': 4}]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['items'][0]['qty'], 4)
        self.assertEqual(self.qty(self.main), before - 4)
        r = self.client_for(self.mgr1).post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 1}]}, format='json')
        r = self.client_for(self.admin).post(f"/api/transfers/{r.json()['id']}/status", {'status': 'shipped', 'items': [{'productId': str(self.prod.pk), 'qty': 0}]}, format='json')
        self.assertEqual(r.json()['code'], 'transfer_empty')

    def test_signed_transfer_approve_release_receive(self):
        from apps.org.models import CompanySettings

        cs = CompanySettings.get()
        cs.transfer_signatures = True
        cs.save()
        sig = 'data:image/png;base64,' + 'A' * 400
        keeper = self.client_for(User.objects.create_user('kmain', 'kmain@x.tz', PW, name='Kmain', role='storekeeper', branch=self.main))
        gm, mgr = self.client_for(self.admin), self.client_for(self.mgr1)
        tid = mgr.post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 10}]}, format='json').json()['id']
        url, before = f'/api/transfers/{tid}/status', self.qty(self.main)
        # the manager cancels an approved transfer only with a reason
        t2 = mgr.post('/api/transfers', {'fromBranchId': str(self.main.pk), 'toBranchId': str(self.b1.pk), 'items': [{'productId': str(self.prod.pk), 'qty': 1}]}, format='json').json()['id']
        gm.post(f'/api/transfers/{t2}/status', {'status': 'approved', 'signature': sig}, format='json')
        self.assertEqual(gm.post(f'/api/transfers/{t2}/status', {'status': 'rejected'}, format='json').json()['code'], 'reason_required')
        r = gm.post(f'/api/transfers/{t2}/status', {'status': 'rejected', 'note': 'Gari halipo'}, format='json')
        self.assertEqual((r.json()['status'], r.json()['history'][-1]['note']), ('rejected', 'Gari halipo'))
        self.assertEqual(gm.post(url, {'status': 'approved'}, format='json').json()['code'], 'signature_required')
        r = gm.post(url, {'status': 'approved', 'signature': sig}, format='json')
        self.assertEqual((r.status_code, r.json()['status']), (200, 'approved'), r.content)
        self.assertEqual(self.qty(self.main), before)  # approval does not move stock
        self.assertEqual(mgr.post(url, {'status': 'shipped', 'signature': sig, 'carrier': 'Juma'}, format='json').status_code, 403)  # not the sending store
        self.assertEqual(keeper.post(url, {'status': 'shipped', 'signature': sig}, format='json').json()['code'], 'carrier_required')
        self.assertEqual(keeper.post(url, {'status': 'shipped', 'signature': sig, 'carrier': 'Juma', 'items': [{'productId': str(self.prod.pk), 'qty': 11}]}, format='json').json()['code'], 'release_too_many')
        r = keeper.post(url, {'status': 'shipped', 'signature': sig, 'carrier': 'Juma Ali', 'items': [{'productId': str(self.prod.pk), 'qty': 8}]}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual((r.json()['items'][0]['qty'], self.qty(self.main)), (8, before - 8))
        self.assertEqual(r.json()['history'][-1]['carrier'], 'Juma Ali')
        self.assertEqual(mgr.post(url, {'status': 'received'}, format='json').json()['code'], 'signature_required')
        r = mgr.post(url, {'status': 'received', 'signature': sig}, format='json')
        self.assertEqual((r.status_code, r.json()['status']), (200, 'received'))
        self.assertEqual([bool(h['signature']) for h in r.json()['history']], [False, True, True, True])

    def test_sell_by_area(self):
        from apps.inventory.models import Product, StockLevel
        from apps.org.models import Unit

        m2 = Unit.objects.create(name_sw='Mita za mraba', name_en='Square metres', by_area=True)
        sh = Product.objects.create(sku='SH-1', name='Shutter', category=self.cat, unit=m2, buy_price=2000, sell_price=3500)
        StockLevel.objects.create(product=sh, branch=self.b1, qty=500)
        s1 = self.client_for(self.sales1)
        body = lambda line: {'items': [line], 'paymentMethod': 'cash', 'status': 'completed'}
        r = s1.post('/api/sales', body({'productId': str(sh.pk), 'qty': 3, 'price': 3500}), format='json')
        self.assertEqual(r.json()['code'], 'size_required')
        r = s1.post('/api/sales', body({'productId': str(sh.pk), 'width': 2.55, 'length': 30, 'price': 3500}), format='json')
        self.assertEqual(r.status_code, 201, r.content)
        it = r.json()['items'][0]
        self.assertEqual((it['qty'], it['width'], it['length'], r.json()['total']), (76.5, 2.55, 30.0, 267750))
        self.assertEqual(float(StockLevel.objects.get(product=sh, branch=self.b1).qty), 423.5)

    def test_service_products(self):
        from apps.inventory.models import Product, StockLevel, StockMovement

        job = Product.objects.create(sku='WS-1', name='Kuchomelea', category=self.cat, unit=self.prod.unit, is_service=True)
        s1 = self.client_for(self.sales1)
        line = {'productId': str(job.pk), 'qty': 1, 'price': 45000, 'note': 'Geti la mteja'}
        r = s1.post('/api/sales', {'items': [line], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual((r.json()['total'], r.json()['items'][0]['note']), (45000, 'Geti la mteja'))
        self.assertFalse(StockLevel.objects.filter(product=job).exists())
        self.assertFalse(StockMovement.objects.filter(product=job).exists())
        r = s1.post('/api/sales', {'items': [{'serviceName': 'Kukata  bati', 'price': 5000, 'note': 'Bati 4'}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        new = Product.objects.get(name='Kukata bati')
        self.assertTrue(new.is_service)
        r = s1.post('/api/sales', {'items': [{'serviceName': 'kukata bati', 'price': 3000, 'note': 'Bati 2'}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.json()['items'][0]['productId'], str(new.pk))
        mixed = {'items': [line, {'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'paymentMethod': 'cash', 'status': 'completed'}
        self.assertEqual(s1.post('/api/sales', mixed, format='json').json()['code'], 'mixed_services')
        r = self.client_for(self.admin).get('/api/products')
        self.assertTrue(next(p for p in r.json() if p['id'] == str(job.pk))['priced'])

    def test_expense_batch(self):
        c = self.client_for(self.mgr1)
        base = {'date': timezone.now().isoformat(), 'branchId': str(self.b1.pk), 'payee': ''}
        r = c.post('/api/expenses/batch', {'items': [{**base, 'purpose': 'Fuel', 'amount': 1000, 'paidFrom': 'takings'}, {**base, 'purpose': 'Lunch', 'amount': 500, 'paidFrom': 'takings'}]}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(len(r.json()), 2)
        # the safe is empty: nothing is saved
        r = c.post('/api/expenses/batch', {'items': [{**base, 'purpose': 'Fuel', 'amount': 1000, 'paidFrom': 'takings'}, {**base, 'purpose': 'Fuel', 'amount': 500, 'paidFrom': 'safe'}]}, format='json')
        self.assertEqual(r.json()['code'], 'safe_short')
        from apps.finance.models import Expense

        self.assertEqual(Expense.objects.count(), 2)

    def test_auto_close_at_midnight(self):
        from datetime import timedelta

        from apps.common.time import local_day
        from apps.finance.models import DailyClosing
        from apps.finance.serializers import auto_close_days
        from apps.org.models import CompanySettings

        r = self.client_for(self.sales1).post('/api/sales', {'items': [{'productId': str(self.prod.pk), 'qty': 1, 'price': 28000}], 'paymentMethod': 'cash', 'status': 'completed'}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        tomorrow = local_day() + timedelta(days=1)
        self.assertEqual(auto_close_days(tomorrow), 0)  # manual mode: nothing happens
        self.assertEqual(self.client_for(self.admin).patch('/api/settings', {'closingMode': 'auto'}, format='json').status_code, 200)
        self.assertEqual(auto_close_days(tomorrow), 1)  # only the branch that sold something
        cl = DailyClosing.objects.get(branch=self.b1, day=local_day())
        self.assertTrue(cl.auto_closed)
        self.assertEqual((cl.total, cl.cash_on_hand), (28000, 28000))
        # a system-closed day skips the accountant: only the General Manager confirms it
        self.assertEqual(self.client_for(self.acc).post(f'/api/closings/{cl.id}/verify', {}, format='json').status_code, 403)
        self.assertEqual(self.client_for(self.acc).post(f'/api/closings/{cl.id}/reject', {'reason': 'Pesa pungufu'}, format='json').status_code, 403)
        r = self.client_for(self.admin).post(f'/api/closings/{cl.id}/reject', {'reason': 'Pesa pungufu'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        cl.refresh_from_db()
        self.assertEqual(cl.status, 'rejected')
        cl.status = 'submitted'
        cl.save()
        self.assertEqual(self.client_for(self.admin).post(f'/api/closings/{cl.id}/verify', {}, format='json').status_code, 200)
        self.assertEqual(auto_close_days(tomorrow), 0)  # once per day
        self.assertEqual(CompanySettings.get().last_auto_close, tomorrow)

    def test_split_payment(self):
        c = self.client_for(self.sales1)
        item = [{'productId': str(self.prod.pk), 'qty': 2, 'price': 28000}]
        r = c.post('/api/sales', {'items': item, 'paymentMethod': 'split', 'status': 'completed', 'splits': [{'method': 'cash', 'amount': 20000}, {'method': 'mpesa', 'amount': 30000}]}, format='json')
        self.assertEqual(r.json()['code'], 'split_mismatch')
        r = c.post('/api/sales', {'items': item, 'paymentMethod': 'split', 'status': 'completed', 'splits': [{'method': 'cash', 'amount': 20000}, {'method': 'mpesa', 'amount': 36000}]}, format='json')
        self.assertEqual(r.status_code, 201, r.content)
        from apps.finance.services import day_money
        from apps.common.time import local_day

        m = day_money(self.b1, local_day())
        self.assertEqual((m['total'], m['lipa_namba'], m['cash_on_hand']), (56000, 36000, 20000))

    def test_verify_with_comment(self):
        from apps.finance.models import DailyClosing
        from apps.common.time import local_day

        cl = DailyClosing.objects.create(branch=self.b1, day=local_day(), submitted_by=self.mgr1)
        r = self.client_for(self.acc).post(f'/api/closings/{cl.pk}/verify', {'note': 'All good'}, format='json')
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()['verifyNote'], 'All good')
