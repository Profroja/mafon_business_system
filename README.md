# Mafon Tanzania ERP

- `backend/`: Django 5.2 + Django REST Framework, PostgreSQL. Serves the API at `/api/`.
- `frontend/`: React + Vite PWA. During development it proxies `/api` and `/media` to Django, so both run on one address.

## First-time setup (development)

### 1. Create the PostgreSQL database (once)

```bash
sudo -u postgres createuser --createdb "$USER"
createdb mafon
```

### 2. Backend

```bash
cd backend
python3 -m venv .venv                       # skip if .venv already exists
.venv/bin/pip install -r requirements.txt
cp .env.example .env                        # skip if .env already exists; set DJANGO_DEBUG=true for development
.venv/bin/python manage.py migrate
.venv/bin/python manage.py setup_defaults   # units (Kipande, Kilo, …) and product categories
.venv/bin/python manage.py createsuperuser  # the General Manager account; asks for a password
.venv/bin/python manage.py runserver 127.0.0.1:8000
```

### 3. Frontend (second terminal)

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and sign in with the General Manager account.

## Getting started in the app

The system starts empty. As General Manager:

1. **Branches**: add the Main Store (Mwanza) first, then the other branches.
2. **Users**: add staff, choosing each person's role, branch and starting password. Staff change it later from their name menu → Change Password.
3. **Products & Stock**: add products, with opening stock if you have it.
4. **Stock Receiving**: record goods from suppliers or from the Main Store.

## Tests

```bash
cd backend && .venv/bin/python manage.py test apps
```

## Roles

| Role | Sees | Can change |
|---|---|---|
| General Manager | all branches | everything, including users and branches |
| Accountant | all branches | daily closing (confirms them), cash flow and expenses only |
| Auditor | all branches | nothing (read-only) |
| Branch Manager | own branch | own branch's operations; approves its expenses and sends the daily closing |
| Sales Person | own branch | sales, customers and sending the daily closing (cost prices hidden) |
| Storekeeper | own branch | products, stock receiving, transfers, stock counts |

The General Manager can also limit any user to chosen pages (Users → permissions).
