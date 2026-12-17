# Ziwani Management

A poultry farm management web application for **Ziwani Poultry Farm** (Meru, Kenya; `Africa/Nairobi` timezone), built as a mobile-first responsive monorepo with future Capacitor Android and iOS packaging in mind.

---

## Project Overview

Ziwani Management replaces paper clipboards and scattered farm notebooks with one centralised system covering daily poultry house operations, feed and health tracking, procurement, finance, customer orders, and deliveries.

- **Currency:** Stored internally as `KES` in integer minor units (cents) and displayed in the UI as `KSh` (`en-KE`).
- **Dates & Timezone:** `DD/MM/YYYY` display format, `Africa/Nairobi` timezone.
- **Egg Inventory Base Unit:** Individual pieces (with packaging conversions configurable in later phases).

---

## Core Modules (`v1.0.0-dev`)

### Live Modules
- **Public Landing Page (`/`):** Responsive marketing page with navigation, feature overview, role summary, and links to sign in or register as a customer. Uses placeholder media and optional `VITE_CONTACT_*` environment variables until verified farm assets are supplied.
- **Authentication & Security (`/login`, `/register`, `/api/auth/*`):**
  - Cookie-based JWT sessions (`ziwani_session`, `HttpOnly`, `SameSite=Lax`, `Secure` in production) with stateless HMAC-SHA256 anti-CSRF protection (`X-CSRF-Token`).
  - `bcryptjs` password hashing, 5-attempt failed-login lockout (`LOGIN_LOCK_MINUTES`), rate limiting, and immediate session revocation via `User.tokenVersion` on logout, role/status change, and password reset.
  - Self-service customer registration (`PENDING` status until approved by an administrator).
- **Users, Audit Logs & Notifications (`/users`, `/api/users/*`, `/api/audit-logs`, `/api/notifications`):** `ADMIN`-only user directory, staff account creation, role/status management, customer approval/rejection, password reset, read-only audit log viewer, and user-scoped notification drawer.
- **Today & Health Operations Dashboard (`/today`, `/api/dashboard/*`):** Role-aware live dashboard for `ADMIN`, `MANAGER`, and `WORKER` (read-only) backed by `GET /api/dashboard/admin`, `GET /api/dashboard/farm-overview`, and `GET /api/dashboard/health-operations`.
- **Houses & Flocks (`/houses`, `/flocks`, `/api/houses/*`, `/api/flocks/*`):** Poultry house registry and capacity occupancy tracking, flock placements, whole-flock transfers, closures, and atomic population lifecycle (`MORTALITY`, `ADDITION`, `ADJUSTMENT`) with append-only `FlockEvent` history.
- **Eggs & Daily Records (`/eggs`, `/api/eggs/*`):** Daily egg collection with grade reconciliation, configurable packaging unit conversions, duplicate prevention, laying-rate calculation, and population snapshots.
- **Feed Management (`/feed`, `/api/feed/*`):** Feed types, integer-gram stock ledger, receipts, flock/house issuances, adjustments, reversals, idempotency, and ledger balance reconciliation.
- **Poultry Health, Vaccinations, Medications, Treatments & Withdrawals (`/health`, `/api/poultry-health/*`):** Health incidents and clinical observations (with atomic mortality linkage), veterinary consultations (`vetContact` masked for `WORKER`), vaccine catalogue/schedules/records and manual reminder sync, medication batch inventory and reconciliation, treatment plans vs. atomic stock-deducted administrations, and independent `EGG`/`MEAT` withdrawal restrictions with authoritative eligibility checks.

- **Customer Portal (`/home`, `/home/notifications`, `/home/account`, `/home/support`, `/api/auth/profile`, `/api/auth/change-password`, `/api/notifications/*`):** Personalized customer dashboard with account status, live notifications, self-service profile updates, password rotation, farm support details, and honest unavailable states for upcoming Products, Orders, and Deliveries modules.

### Planned / Placeholder Routes (Future Phases)
The role-aware application shell, navigation, and route guards are live, while the following module pages currently render unavailable/placeholder states:
- **Money & Procurement:** Finance (`/finance`), Suppliers (`/suppliers`)
- **Sales & Delivery:** Customers (`/customers`), Orders (`/orders`, `/home/orders`), Deliveries (`/deliveries`, `/home/deliveries`), Products catalogue (`/home/products`), Driver portal (`/driver`)
- **Insights:** Reports (`/reports`)

---

## Tech Stack

Verified from `package.json`, `client/package.json`, `server/package.json`, and `shared/package.json`:

| Layer | Technologies |
|---|---|
| **Runtime** | Node.js `>=26.15.0` (26 Active LTS), npm `>=11` (npm workspaces) |
| **Frontend (`client/`)** | React 19, TypeScript, Vite 8, Tailwind CSS 3.4, React Router v6, TanStack Query v5, React Hook Form, Zod, Lucide React |
| **Backend (`server/`)** | Node.js, Express 5, TypeScript (`tsx`), Prisma ORM 6, SQLite (dev), `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, Zod |
| **Shared (`shared/`)** | Shared TypeScript types, constants (`ROLES`, `USER_STATUSES`, `ROLE_HOME`), integer-minor-unit money helpers, and Zod validators |
| **Testing** | Vitest, Supertest, Testing Library (`@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`), `jsdom`, Playwright (`playwright-core` for QA verification) |

---

## Local Setup & Installation

### Prerequisites
- **Node.js `26.15.0`** or newer (`.node-version` and `.nvmrc` included)
- **npm `11+`**

### 1. Clone and install dependencies
```powershell
git clone https://github.com/beingickonic/ziwani-management-sys.git
cd ziwani-management-sys
npm ci
```

### 2. Configure environment variables
Copy `server/.env.example` to `server/.env` and set your local values (never commit `server/.env`):
```powershell
Copy-Item server\.env.example server\.env
```

#### Server environment variables (`server/.env`)
| Variable | Required | Default | Description |
|---|---|---|---|
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `JWT_SECRET` | **Yes** | — | Random secret string, minimum 32 characters |
| `DATABASE_URL` | **Yes** | `file:./dev.db` | SQLite connection string (relative to `server/prisma/`) |
| `PORT` | No | `4000` | API server port |
| `CLIENT_ORIGIN` | No | `http://localhost:5173` | Allowed CORS origin |
| `SESSION_HOURS` | No | `8` | JWT / session cookie lifetime in hours |
| `LOGIN_LOCK_MINUTES` | No | `15` | Lockout duration after 5 failed login attempts |
| `LOGIN_RATE_LIMIT_MAX` | No | `30` | Max `/api/auth/login` requests per 15 min window |
| `REGISTER_RATE_LIMIT_MAX` | No | `10` | Max `/api/auth/register` requests per hour |
| `TRUST_PROXY` | No | `false` | Set `true` behind a reverse proxy |
| `SEED_ADMIN_EMAIL` | For seed | — | Initial `ADMIN` email used by `npm run db:seed` |
| `SEED_ADMIN_PASSWORD` | For seed | — | Initial `ADMIN` password (min 8 chars) |
| `SEED_ADMIN_NAME` | No | `Farm administrator` | Display name for seeded `ADMIN` |
| `DEMO_PASSWORD` | For demo seed | — | Password used by `npm run db:seed:demo` (non-production only) |

#### Optional client environment variables (`client/.env`)
| Variable | Default | Description |
|---|---|---|
| `VITE_API_URL` | `""` (uses Vite `/api` proxy in dev) | Backend base URL for standalone/Capacitor builds |
| `VITE_CONTACT_PHONE` | unset | Farm contact phone shown on landing footer when set |
| `VITE_CONTACT_EMAIL` | unset | Farm contact email shown on landing footer when set |

### 3. Run database migrations and seed
```powershell
npx prisma generate --schema server/prisma/schema.prisma
npm run db:migrate -w server -- --name init
npm run db:seed
```
*(Optional, local development only)* Seed one active test account per non-admin role (`demo.<role>@ziwani.test` using `DEMO_PASSWORD`):
```powershell
npm run db:seed:demo -w server
```

### 4. Start the development servers
```powershell
npm run dev
```
- **Web client:** `http://localhost:5173` (proxies `/api` to `http://localhost:4000`)
- **API server:** `http://localhost:4000`

### 5. Run tests, typechecks, and production build
```powershell
npm test
npm run typecheck
npm run build
```

---

## Project Structure

```text
ziwani-management-sys/
├── client/                     # React 19 + Vite + Tailwind 3.4 frontend
│   ├── index.html              # Entry HTML with Public Sans & inline SVG favicon
│   ├── tailwind.config.ts      # Brand palette, typography, spacing & radius tokens
│   └── src/
│       ├── app/                # Router (App.tsx) & role route guards (RouteGuards.tsx)
│       ├── components/         # Reusable UI primitives, DataTable, Modal, Drawer, SVG charts
│       ├── features/           # AuthContext, AuthShell, dashboard modals, landing sections
│       ├── layouts/            # AppLayout, Sidebar, TopBar, BottomBar, AddMenu, ModuleSearch
│       ├── lib/                # API fetch wrapper, formatters, navigation config, mockToday
│       ├── pages/              # Landing, Login, Register, Today, Users, Home, Driver, Placeholders
│       └── services/           # auth.ts & users.ts API clients
├── server/                     # Express 5 + Prisma + SQLite backend
│   ├── prisma/
│   │   ├── schema.prisma       # Phase 1 models: User, LoginAttempt, AuditLog, Notification
│   │   ├── migrations/         # Prisma SQL migrations
│   │   ├── seed.ts             # Initial ADMIN seed from env
│   │   └── seed-demo.ts        # Local-only demo role seeder
│   ├── src/
│   │   ├── config/             # Zod-validated environment configuration
│   │   ├── lib/                # Prisma client, bcryptjs, JWT/CSRF tokens, cookies, HttpError
│   │   ├── middleware/         # requireAuth, requireRole, rateLimit, errorHandler
│   │   ├── routes/             # /api/health, /api/auth, /api/users
│   │   └── services/           # auth.service, users.service, audit.service
│   └── tests/                  # Vitest + Supertest integration suite (isolated test.db)
├── shared/                     # @ziwani/shared workspace (constants, money, validators, types)
├── docs/                       # Architecture, design inspection, QA screenshots & phase reports
├── mobile/                     # Reserved for Phase 8 Capacitor configuration
└── package.json                # Root npm workspaces scripts
```

---

## Known Setup Notes & Security Checklist

1. **Set `JWT_SECRET` before starting:** The server refuses to start if `JWT_SECRET` is missing or shorter than 32 characters.
2. **Rotate default/seeded credentials before production:** Replace `JWT_SECRET`, `SEED_ADMIN_PASSWORD`, and never run `db:seed:demo` in production (the script blocks `NODE_ENV=production`).
3. **Database migrations:** Always run `npx prisma migrate deploy --schema server/prisma/schema.prisma` in new environments; never commit `*.db` or `.env` files.
4. **Demonstration data:** The `/today` dashboard currently displays clearly labelled example data (`mockToday.ts`), and `RecordEggsModal` / `RecordWeightModal` validate locally without persisting to the server yet.
5. **Landing page assets:** Optimised WebP and JPEG brand photos (`hero-pasture-houses`, `records-layer-house`, `sales-packing-broilers`) and transparent logo variants (`logo-color`, `logo-white`, `mark-color`, `mark-white`, `favicon-32.png`, `apple-touch-icon.png`, `icon.png`) live in `client/public/brand/`. Regenerate photos with `npm run brand:optimize` (defaults to `scratch/brand-originals/`) and logo variants from `docs/brand-source/ziwani_management_logo.webp` with `npm run brand:logo`. Configure `VITE_CONTACT_PHONE` / `VITE_CONTACT_EMAIL` before public launch.
