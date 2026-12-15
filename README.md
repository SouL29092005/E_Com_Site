<div align="center">
  <img src="frontend/public/favicon.svg" alt="Atelier Kin logo" width="96" />

  # Atelier Kin

  **A considered multi-vendor marketplace for independent homeware studios**

  [![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
  [![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)](https://vite.dev/)
  [![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
  [![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
  [![Firebase](https://img.shields.io/badge/Firebase-DD2C00?style=for-the-badge&logo=firebase&logoColor=white)](https://firebase.google.com/)
  [![Stripe](https://img.shields.io/badge/Stripe-635BFF?style=for-the-badge&logo=stripe&logoColor=white)](https://stripe.com/)
</div>

Atelier Kin is a full-stack, multi-vendor homewares marketplace. Buyers browse
a curated catalog, keep a local cart, complete purchases through Stripe, and
track order history. Sellers publish listings, manage available stock, review
paid orders, and update fulfillment progress. Card data is entered on Stripe's
hosted Checkout page and is never handled by this application.

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 8, React Router, TanStack React Query, Tailwind CSS 4, Base UI, Recharts |
| Authentication | Firebase Authentication (email/password), Google Firebase token verification, JWT HTTP-only session cookies |
| Backend | Python 3.11+, FastAPI, Uvicorn, Pydantic, Motor, PyMongo, Google Auth |
| Database | MongoDB 6+ with startup-created indexes and catalog seed data |
| Payments | Stripe Checkout and signed Stripe webhooks |
| Testing | Pytest, Pytest-xdist, HTTPX, Playwright |

## Why Firebase authentication

Firebase is the storefront's primary authentication provider. It gives buyers
and sellers email/password sign-up and sign-in, Firebase user identity, password
validation, and email verification support without exposing Firebase tokens or
credentials through the application API.

- Firebase Web SDK creates and signs in the browser-side user.
- The frontend sends the short-lived Firebase ID token to
  `POST /api/auth/firebase/session`.
- The FastAPI backend verifies the token with Google's public signing keys and
  confirms it belongs to the configured Firebase project.
- A verified profile is linked to a MongoDB account by Firebase UID or verified
  email, with buyer/seller roles enforced and never changed during sign-in.
- The backend creates a signed, HTTP-only, SameSite=Lax application cookie for
  subsequent API requests. Logout revokes the account's active session version.
- Legacy password signup/login routes remain available for existing API clients,
  but the React storefront uses the Firebase session flow.

## Features

- Curated product catalog with category, search, stock, and sort filters.
- Product detail view, stock-aware cart, and cart persistence in local storage.
- Server-authoritative catalog prices, promo validation, tax/shipping total
  calculation, and atomic inventory reservation when an order is submitted.
- Stripe Checkout sessions, signed webhook verification, payment confirmation,
  cancellation, and stock release for expired sessions.
- Buyer and seller signup/login with Firebase Authentication email/password,
  server-verified Firebase ID tokens, role-checked API access, signed HTTP-only
  session cookies, and account-wide session revocation on logout.
- Firebase UIDs are linked to MongoDB buyer/seller profiles; existing profiles
  can only be linked using a verified Firebase email, and their role cannot be
  changed during sign-in.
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

2. Configure Firebase Authentication. In the Firebase console, create a
   project, add a Web app, and enable **Authentication → Sign-in method →
   Email/Password**. Add `localhost` to Authentication's authorized domains.
   Copy the Web app config values from **Project settings → General**.

3. Create the backend and frontend configurations:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   Copy-Item frontend\.env.example frontend\.env.local
   ```

   Set `FIREBASE_PROJECT_ID` in `backend\.env` and all `VITE_FIREBASE_*` values
   in `frontend\.env.local`. Set `JWT_SECRET` before creating accounts. Edit
   `MONGO_URL` if MongoDB is not listening at `127.0.0.1:27017`, and set Stripe
   test keys before checkout.

4. Install and start the backend in one PowerShell window:

   ```powershell
   cd backend
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   python -m uvicorn server:app --reload --host 127.0.0.1 --port 8001
   ```

5. Install and start the frontend in another PowerShell window:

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
| `FIREBASE_PROJECT_ID` | Yes for Firebase authentication | Your Firebase project ID. Find it in Firebase Console → **Project settings → General**. It is also set as `VITE_FIREBASE_PROJECT_ID` in `frontend/.env.local`. |
| `AUTH_COOKIE_SECURE` | Production | `true` when the app is served over HTTPS; use `false` for local HTTP development. The session cookie is HTTP-only and SameSite=Lax. |
| `CORS_ORIGINS` | Optional | Comma-separated frontend origins. Defaults to `http://localhost:3000,http://127.0.0.1:3000`. Keep explicit origins when deploying. |
| `STRIPE_SECRET_KEY` | Yes for checkout | Stripe secret API key. Obtain a test key from the Stripe Dashboard under **Developers → API keys**. Use `sk_test_...` for testing; keep it private. |
| `STRIPE_WEBHOOK_SECRET` | Yes for checkout | Stripe webhook signing secret. Obtain it from `stripe listen` for local development or the webhook endpoint settings in the Stripe Dashboard. It begins with `whsec_`. |
| `FRONTEND_URL` | Optional | Public URL used for Stripe success/cancel redirects. Defaults to `http://localhost:3000`; set it to the deployed storefront origin in production. |

The Firebase Web app values belong in `frontend/.env.local` (copied from
`frontend/.env.example`) and are intentionally public client configuration:

| Variable | Required | Value |
| --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Yes | The Web API key shown in Firebase Console → **Project settings → General → Your apps**. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | The web app's auth domain, usually `<project-id>.firebaseapp.com`. |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Your Firebase project ID, matching the backend setting. |
| `VITE_FIREBASE_APP_ID` | Yes | The Web app ID shown in the Firebase Web app configuration. |

No Firebase service-account private key is required. The backend verifies ID
tokens against Google's public signing keys and the configured project ID.
Restart the Vite dev server after changing frontend environment variables.
If a Firebase signup matches an existing password-based account, the app sends
an email verification link before linking the identities; configure Firebase's
Authentication email template and have the user verify their address before
signing in again.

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
- `POST /api/auth/firebase/session` — verify a Firebase ID token, create or
  link its buyer/seller profile, and issue the HTTP-only application session.
- `POST /api/auth/signup` and `POST /api/auth/login` — legacy password-based
  endpoints retained for existing API clients; the storefront uses Firebase.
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

## Future improvements

Atelier Kin has a solid marketplace foundation, and the following improvements
would take it closer to a production-ready platform:

- Add seller verification, identity checks, moderation, and an admin dashboard.
- Introduce Stripe Connect for marketplace onboarding, seller payouts, refunds,
  split payments, and per-seller settlement reporting.
- Add cloud image uploads, image optimization, media libraries, and CDN delivery.
- Support social sign-in and multi-factor authentication through Firebase.
- Add real-time inventory updates, low-stock alerts, and back-in-stock
  notifications.
- Provide wishlist, saved searches, product reviews, ratings, and rich seller profiles.
- Build shipping integrations for carrier rates, labels, tracking events, and
  automated delivery notifications.
- Add promotions, discounts, loyalty rewards, taxes by region, and more flexible
  shipping policies.
- Expand search with filters, autocomplete, and an Elasticsearch or vector-based
  search experience.
- Improve observability with structured logging, metrics, tracing, error tracking,
  backups, database monitoring, and deployment automation.
- Add deployment profiles for managed hosting, staging environments, CI/CD,
  infrastructure-as-code, and automated database migrations.
