# Atelier Kin

Atelier Kin is a multi-vendor homewares marketplace built with React, TypeScript,
Vite, FastAPI, and MongoDB. Buyers browse the catalog, keep a local cart, check
out through Stripe, and see order history in their account. Sellers manage their
own listings, available stock, paid orders, and fulfillment progress. Card data
is entered on Stripe's hosted page and is never handled by this application.

## Features

- Curated product catalog with category, search, stock, and sort filters.
- Product detail view, stock-aware cart, and cart persistence in local storage.
- Server-authoritative catalog prices, promo validation, tax/shipping total
  calculation, and atomic inventory reservation when an order is submitted.
- Stripe Checkout sessions, signed webhook verification, payment confirmation,
  cancellation, and stock release for expired sessions.
- Buyer and seller signup/login with bcrypt password hashes, role-checked API
  access, signed HTTP-only session cookies, and account-wide session revocation
  on logout.
- Buyer-owned order history and account page; order lookups cannot expose another
  buyer's order.
- Seller-owned product creation, detail and inventory edits, listing
  pause/publish controls, and per-seller paid-order fulfillment tracking.
- Seller order views expose shipping details only to the seller(s) responsible
  for those purchased line items.
- MongoDB indexes and seed catalog data created by the backend on startup.
- Responsive React storefront with explicit loading, empty, and API error states.

## Requirements

- Python 3.11 or later.
- Node.js 20 or later and npm.
- MongoDB 6 or later, either local or hosted.

## Local setup (Windows PowerShell)

1. Start MongoDB. If Docker is installed, a local development instance can be
   started with:

   ```powershell
   docker run --name atelier-kin-mongo -p 27017:27017 -d mongo:7
   ```

   Otherwise install and start MongoDB Community Server, or use a MongoDB Atlas
   connection string.

2. Create the backend configuration:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

   Edit `backend\.env` if MongoDB is not listening at `127.0.0.1:27017`. Set
   `JWT_SECRET` before creating accounts, and Stripe test keys before checkout.

3. Install and start the backend in one PowerShell window:

   ```powershell
   cd backend
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   python -m uvicorn server:app --reload --host 127.0.0.1 --port 8001
   ```

4. Install and start the frontend in another PowerShell window:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

   Open `http://localhost:3000`. The Vite server proxies `/api` requests to
   `http://localhost:8001`; no frontend API URL is required.

The backend seeds the catalog when its collection is empty. API documentation is
available at `http://localhost:8001/docs`; `GET /api/health` checks MongoDB
connectivity.

For local payment testing, install the Stripe CLI, then in a third terminal run:

```powershell
stripe listen --forward-to localhost:8001/api/orders/webhook
```

Copy the `whsec_...` signing secret printed by the CLI into `STRIPE_WEBHOOK_SECRET`
in `backend\.env`, then restart the backend. The CLI forwards payment and session
expiry events required to update order status and release reserved stock.

## Configuration

Copy `backend\.env.example` to `backend\.env` and set:

| Variable | Required | Value |
| --- | --- | --- |
| `MONGO_URL` | Yes | MongoDB connection URI. Local default: `mongodb://127.0.0.1:27017`; for Atlas, obtain the URI from the cluster's **Connect → Drivers** page and replace its username, password, and database as needed. |
| `DB_NAME` | Yes | Database name. Default: `atelier_kin`. |
| `JWT_SECRET` | Yes for accounts | A random secret of at least 32 characters. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"` and keep it private. |
| `AUTH_COOKIE_SECURE` | Production | `true` when the app is served over HTTPS; use `false` for local HTTP development. The session cookie is HTTP-only and SameSite=Lax. |
| `CORS_ORIGINS` | Optional | Comma-separated frontend origins. Defaults to `http://localhost:3000,http://127.0.0.1:3000`. Keep explicit origins when deploying. |
| `STRIPE_SECRET_KEY` | Yes for checkout | Stripe secret API key. Obtain a test key from the Stripe Dashboard under **Developers → API keys**. Use `sk_test_...` for testing; keep it private. |
| `STRIPE_WEBHOOK_SECRET` | Yes for checkout | Stripe webhook signing secret. Obtain it from `stripe listen` for local development or the webhook endpoint settings in the Stripe Dashboard. It begins with `whsec_`. |
| `FRONTEND_URL` | Optional | Public URL used for Stripe success/cancel redirects. Defaults to `http://localhost:3000`; set it to the deployed storefront origin in production. |

Tax is currently estimated at 8.25%; shipping is $18 below the $300 free-shipping
threshold. Set the applicable tax and shipping policy in the order pricing logic
before accepting production orders. SMTP and cloud-storage credentials are not
used; sellers provide image URLs rather than uploading files.

Seller accounts can publish and fulfill orders, but marketplace seller
verification, shipping-label purchase, Stripe Connect onboarding, and seller
payout distribution are not implemented. Checkout payments are processed by the
configured Stripe account; do not accept marketplace sales until your seller
payment and compliance model is in place.

Keep `backend\.env` private; it is ignored by Git. Never commit database
credentials.
State-changing API requests also validate browser `Origin` headers against
`CORS_ORIGINS`; configure the exact storefront origin when deploying.

## Development and verification

Backend tests (the tests use an in-memory database double and do not require a
running MongoDB instance):

```powershell
cd backend
python -m pytest -n 0
```

Frontend checks:

```powershell
cd frontend
npm run typecheck
npm run lint
npm run build
```

The Playwright configuration is in `tests\playwright.config.ts`. Install the
test runner and its matching Chromium browser before running the browser suite:

```powershell
cd tests
npm install
npx playwright install chromium
npx playwright test
```

## API

- `GET /api/` — basic API status.
- `GET /api/health` — API and MongoDB readiness.
- `POST /api/auth/signup` — create a buyer or seller account and sign in.
- `POST /api/auth/login` — sign in to a buyer or seller account.
- `GET /api/auth/me` — get the current account.
- `POST /api/auth/logout` — revoke all active sessions for this account.
- `GET /api/products` — catalog list; supports `category`, `search`,
  `in_stock_only`, and `sort` query parameters.
- `GET /api/products/{product_id}` — product details.
- `GET /api/products/mine` — current seller's listings.
- `POST /api/products` — create a seller-owned listing.
- `PATCH /api/products/{product_id}` — update or pause/publish a seller-owned listing.
- `POST /api/orders` — buyer-only checkout. Product IDs and quantities are
  accepted; prices and totals are calculated by the backend.
- `GET /api/orders/mine` — current buyer's order history.
- `GET /api/orders/checkout/{session_id}` — verify successful Stripe payment and
  return a non-sensitive order confirmation.
- `POST /api/orders/{order_id}/cancel` — expire an unpaid checkout session and
  restore its reserved stock.
- `POST /api/orders/webhook` — verify Stripe events and mark orders paid or
  release stock when a Checkout session expires.
- `GET /api/orders/{order_id}` — retrieve the current buyer's order summary and
  purchased items (no shipping address is returned).
- `GET /api/seller/orders` — view paid orders containing the seller's items and
  the address needed to fulfill them.
- `PATCH /api/seller/orders/{order_id}` — advance fulfillment through
  `processing`, `shipped`, and `delivered`, optionally saving a tracking number.

Orders reserve stock while checkout is pending. Failed reservations return
HTTP 409, and any stock reserved earlier in that same failed request is restored.
Stripe API calls fail with an explicit service error when `STRIPE_SECRET_KEY` is
not configured; no fake or unpaid order is marked as paid.
