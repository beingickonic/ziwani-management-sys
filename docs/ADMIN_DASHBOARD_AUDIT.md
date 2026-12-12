# Ziwani Management — Admin Dashboard Audit & Requirements Matrix

**Date:** 2026-12-12  
**Scope:** Phase A–C inspection and requirements definition for the Ziwani Poultry Farm Admin Dashboard.  
**Status:** Steps 1–4 implemented and verified (see `docs/ADMIN_DASHBOARD_COMPLETION_REPORT.md`). Phase 2+ farm/finance/sales modules remain awaiting implementation.

---

## Phase A — Existing Implementation Inventory

### 1. Fully Implemented and Functional
- **Authentication & Session Security (`server/src/routes/auth.routes.ts`, `server/src/services/auth.service.ts`, `client/src/features/auth/AuthContext.tsx`):**
  - HTTP-only `ziwani_session` cookie + stateless HMAC `X-CSRF-Token`, 5-attempt lockout, `tokenVersion` session revocation, `/api/auth/me` session hydration.
- **Role-Based Navigation & Route Guards (`client/src/lib/navigation.ts`, `client/src/app/RouteGuards.tsx`, `server/src/middleware/auth.ts`):**
  - `ADMIN` sees all 5 sidebar groups (`Farm`, `Money`, `Sales`, `Insights`, `Admin`), including `Users and approvals` (`/users`), which is hidden from all other roles on the client and guarded by `requireRole('ADMIN')` on the server.
- **Pending Customer Approvals (`client/src/pages/UsersPage.tsx`, `server/src/routes/users.routes.ts`, `server/src/services/users.service.ts`):**
  - Lists `CUSTOMER` accounts in `PENDING` status (`GET /api/users/pending-customers`), supports `Approve` (`POST /api/users/:id/approve`) and `Reject` (`POST /api/users/:id/reject`), writes `AuditLog` entries, and drives the real `ADMIN` notification bell badge count in `TopBar.tsx`.
- **Admin Password Reset API (`POST /api/users/:id/reset-password`):**
  - Implemented and tested on the server (resets password, clears lockout, increments `tokenVersion`, writes `AuditLog`), **but has no UI yet** on `/users`.
- **Shared UI & Chart Primitives (`client/src/components/`):**
  - `Panel`, `PageHeader`, `DataTable` (responsive table → mobile card list), `Modal`, `Drawer`, `StatusDot`, `Toast`, `LineChart` (SVG), and `BarChart` (SVG) are built and tested.
- **API Health Check (`GET /api/health`):**
  - Live SQLite connectivity check (`SELECT 1`).

### 2. Implemented but Incomplete
- **Users and Approvals (`/users`):** Only shows `Customers waiting for approval`. Missing: full user directory (staff + customers), role/status filtering, staff account creation, account activation/disabling, and UI for the existing `reset-password` endpoint.
- **Notifications (`TopBar.tsx`, `Notification` model):** `Notification` table exists in `schema.prisma` and `registerCustomer` writes `CUSTOMER_PENDING` notifications for active admins, **but** there is no `/api/notifications` endpoint or dropdown/panel to view or mark notifications as read; `TopBar` only queries `/api/users/pending-customers` for `ADMIN` and shows a placeholder toast for other roles.
- **Top Bar Search (`ModuleSearch.tsx`):** Searches navigation module names only; does not search farm records, users, or orders.
- **Quick-Add Menu (`AddMenu.tsx`):** `Record eggs` opens `RecordEggsModal`; all other entries (`Record mortality`, `Log feed use`, `Record vaccination`, `Add expense`, `New order`) trigger a `"This module is not built yet."` toast.

### 3. Displaying Mock or Hardcoded Data
- **Today Dashboard (`client/src/pages/TodayPage.tsx`, `client/src/lib/mockToday.ts`):**
  - Displays a prominent amber banner: *"Demonstration data. These figures are examples and are not Ziwani Poultry Farm records."*
  - All 6 summary stats (`Houses: 4`, `Birds: 5,600`, `Eggs collected: 2,296`, `Deaths today: 6`, `Feed used (kg): 451`, `Income today: KSh 40,475`), all 5 `Needs attention` items, all 4 `House board` rows (`LAY-01A`, `LAY-02B`, `LAY-03C`, `BRO-11C`), the 14-day egg trend (`LineChart`), and the 7-day income/expenses (`BarChart`) are generated deterministically by `getMockToday()`.
  - `RecordEggsModal` and `RecordWeightModal` validate locally and show a toast (`Eggs saved` / `Weight saved`) without calling any API or persisting data.

### 4. Missing Entirely (No UI, No API, No Schema Yet)
- Dedicated **Admin Dashboard** endpoint (`GET /api/dashboard/admin` or `/api/today`) and executive/financial/operational widgets.
- **Audit Log Viewer** UI and `GET /api/audit-logs` endpoint (table `AuditLog` exists and is populated on auth/user events, but has no read API or UI).
- **Staff & Role Management UI** (creating staff, changing roles, disabling accounts).
- **Administrative Settings** (configurable egg tray/packaging conversions, low-stock thresholds, farm contact settings).
- **Date-range filtering** on dashboard KPIs and charts.

### 5. Dependent on Unbuilt Farm / Finance / Sales Modules
The current Prisma schema (`server/prisma/schema.prisma`) contains **only 4 identity/security models**: `User`, `LoginAttempt`, `AuditLog`, and `Notification`. There are **no** database models, services, or routes yet for:
- **Flocks & Houses:** `House`, `Flock`, `FlockMovement`, `DailyProduction`, `EggCollection`, `MortalityRecord`, `WeightRecord`
- **Feed & Inventory:** `FeedItem`, `FeedStock`, `FeedConsumption`, `StockMovement`, `Medicine`
- **Health & Veterinary:** `Vaccination`, `HealthRecord`, `TreatmentRecord`
- **Procurement & Suppliers:** `Supplier`, `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceipt`
- **Finance:** `FinanceCategory`, `FinancialTransaction`, `Payment`, `Expense`
- **Sales & Delivery:** `CustomerProfile`, `Product`, `Order`, `OrderItem`, `Delivery`, `DeliveryItem`

All operational and financial KPIs on the Admin Dashboard depend on those models and services existing before real figures can be computed.

---

## Phase B — Admin Dashboard Requirements Matrix

### 1. Executive Overview
| Requirement | Definition / Rule |
|---|---|
| Total active birds | Sum of `currentPopulation` across `ACTIVE` flocks |
| Eggs collected today | Sum of pieces collected today (`Africa/Nairobi` day boundary); packaging conversions applied at display only |
| Daily egg production rate | `(eggsCollectedToday / activeLayerBirds) * 100` (%), shown as `—` if 0 active layer birds |
| Total sales (period) | Confirmed/completed `Order` totals in `KES` minor units (`amountMinor`); excludes cancelled/draft orders |
| Total expenses (period) | Recorded `Expense` / approved `PurchaseOrder` liabilities in `KES` minor units |
| Net operating result | Accrual-based operating result (`recognizedSalesMinor - recognizedExpensesMinor`) — **never** mixed with cash-only totals without labelling |
| Outstanding customer balances | `sum(confirmedOrderTotalMinor - sum(settledCustomerPaymentsMinor))` |
| Pending approvals | Live count of `User` where `role = 'CUSTOMER'` and `status = 'PENDING'` *(live today)* |
| Critical farm alerts | Aggregated count of overdue vaccinations, low-stock items, high-mortality flags, and unrecorded houses |

### 2. Farm Performance Analytics
- **Egg production trends:** Daily pieces collected over selectable range (7d / 14d / 30d / custom).
- **Sales trends & Expenses trends:** Daily `KES` minor-unit series over the selected date range.
- **Revenue vs. expenses:** Grouped daily/weekly comparison (matching `BarChart` visual style).
- **Flock performance & production comparisons:** Per-house / per-flock laying rate, mortality rate, and feed conversion where weight/feed records exist.
- **Date-range filtering:** Preset ranges (`Today`, `7 days`, `14 days`, `30 days`) + custom `DD/MM/YYYY` range, clamped and validated with Zod.

### 3. Operational Overview
- **Poultry houses & active flocks:** House board showing house code, flock type, active bird count, today's recording status (`Recorded` / `Not recorded` / `Needs attention`), eggs, mortality, and feed used (kg).
- **Feed stock & Medicine stock:** Current balances vs. reorder thresholds; medicine expiry warnings.
- **Egg inventory:** Available saleable pieces on hand (never negative).
- **Dispatch activity:** Orders awaiting dispatch, deliveries in transit, completed deliveries today.
- **Low-stock, health & mortality alerts:** Prioritised actionable list (`Needs attention` panel).

### 4. Financial Overview & Authoritative Accounting Rules
To prevent double-counting or misleading profit figures:
1. **Integer minor units only (`KES` cents):** All server aggregation uses integer arithmetic (`BigInt` / safe integers); never JavaScript floats.
2. **Distinct financial concepts (never conflated):**
   - **Sales recorded (Revenue):** Total of `CONFIRMED` / `FULFILLED` orders (excludes `PENDING`, `CANCELLED`).
   - **Cash received (Cashflow):** Sum of settled `Payment` records from customers (an order is **not** treated as paid when created).
   - **Expenses incurred:** Sum of posted `Expense` records + received `GoodsReceipt` / `PurchaseOrder` payables (no double counting when an expense pays a PO).
   - **Cash paid out:** Sum of settled supplier `Payment` + paid `Expense` records.
   - **Customer receivables:** Confirmed order totals minus settled customer payments.
   - **Supplier payables:** Approved/received procurement totals minus settled supplier payments.
3. **Immutable audit trail:** Financial reversals/refunds are explicit negative/reversal entries, never silent deletes.

### 5. Administration
- **User management:** List all users, filter by `role` and `status`, create staff accounts, update role/status (`ACTIVE` / `DISABLED`), and trigger password reset (revoking active sessions).
- **Pending customer approvals:** Existing `/users` approval & rejection queue (with rejection reason).
- **Recent activity & Audit logs:** Filterable `AuditLog` feed (`action`, `userId`, `entity`, date range).
- **System notifications:** Read/unread list from `Notification` table with mark-as-read.
- **Administrative settings:** Configurable farm settings (egg tray size, low-stock defaults, public contact info).

---

## Phase C — Data & Functionality Audit Matrix

*Legend for Status: **Live** = backed by real DB now; **Partial** = DB table exists, API/UI missing; **Dependent** = requires future module(s).*

| Dashboard Item | DB Source | Backend Service / API | Calculation Method | Permissions | Empty / Loading / Error States | Current Status |
|---|---|---|---|---|---|---|
| **Pending customer approvals count & table** | `User` (`role='CUSTOMER'`, `status='PENDING'`) | `users.service.ts` → `GET /api/users/pending-customers` | `COUNT` / `findMany` ordered by `createdAt ASC` | `ADMIN` only (`requireRole('ADMIN')`) | Empty: *"No customers are waiting"*; Loading: text; Error: inline alert | **Live** |
| **User directory, staff create, disable, reset UI** | `User` | `users.service.ts` (`reset-password` exists; list/create/status missing) | Filtered query + `tokenVersion` bump on disable/reset | `ADMIN` only | Empty table state; form validation errors; toast confirmation | **Partial** (backend reset exists; list/create/UI missing) |
| **Recent security & admin activity** | `AuditLog` | *Missing* (`GET /api/audit-logs`) | `findMany` joined with `User.fullName`, paginated | `ADMIN` only | Empty: *"No activity recorded"*; Error: inline alert | **Partial** (`AuditLog` populated; no read API/UI) |
| **Admin notifications feed** | `Notification` | *Missing* (`GET /api/notifications`, `PATCH .../read`) | Unread count + recent list for `req.auth.user.id` | Authenticated user (scoped to own `userId`) | Empty: *"No new notifications."* | **Partial** (`Notification` populated on register; no API/UI) |
| **Total active birds & active houses** | *Missing* (`House`, `Flock`) | *Missing* (`dashboard.service` / `flocks.service`) | `COUNT(House WHERE active)`, `SUM(Flock.currentPopulation WHERE status='ACTIVE')` | `ADMIN`, `MANAGER`, `WORKER` (summary) | Empty: `0` with *"No active flocks yet"* | **Dependent** (Phase 2: Houses & Flocks) |
| **Eggs collected today & production rate** | *Missing* (`EggCollection`, `DailyProduction`) | *Missing* (`dashboard.service` / `eggs.service`) | `SUM(pieces)` for Nairobi today; rate = `eggs / layerBirds * 100` | `ADMIN`, `MANAGER`, `WORKER` | `0` eggs; rate `—` when 0 layer birds | **Dependent** (Phase 2/3: Daily Records & Eggs) |
| **House board table** | *Missing* (`House`, `Flock`, `DailyProduction`) | *Missing* (`GET /api/dashboard/today`) | Left join active houses with today's production/mortality/feed | `ADMIN`, `MANAGER`, `WORKER` | Empty: *"No houses configured"* | **Dependent** (Phase 2/3) |
| **14-day egg production chart** | *Missing* (`EggCollection`) | *Missing* (`GET /api/dashboard/analytics`) | Group daily `SUM(pieces)` across date range, zero-fill missing days | `ADMIN`, `MANAGER` | Empty chart message: *"No egg records in this period"* | **Dependent** (Phase 2/3) |
| **Feed & medicine low-stock alerts** | *Missing* (`FeedItem`, `FeedStock`, `Medicine`) | *Missing* (`inventory.service`) | `currentQtyKg <= reorderLevelKg` or `expiryDate <= today + 14d` | `ADMIN`, `MANAGER`, `WORKER` (read) | Omitted from alerts if none low | **Dependent** (Phase 3/4: Feed, Health, Inventory) |
| **Vaccination & health alerts** | *Missing* (`Vaccination`, `MortalityRecord`) | *Missing* (`health.service`) | Due/overdue schedules + mortality spike threshold | `ADMIN`, `MANAGER`, `WORKER` | Omitted from alerts if none due | **Dependent** (Phase 3/4: Health) |
| **Sales, Expenses, Net operating result & chart** | *Missing* (`Order`, `Payment`, `Expense`, `PurchaseOrder`) | *Missing* (`finance.service`) | Integer-cent sums over `dateRange` per accounting rules in Phase B.4 | `ADMIN`, `MANAGER` (restricted; never `WORKER`/`DRIVER`/`CUSTOMER`) | `KSh 0` when no posted transactions in range | **Dependent** (Phase 5: Finance & Phase 6: Sales) |
| **Customer & Supplier balances** | *Missing* (`Order`, `Payment`, `PurchaseOrder`) | *Missing* (`finance.service`) | Confirmed orders minus settled payments; approved/received POs minus supplier payments | `ADMIN`, `MANAGER` | `KSh 0` | **Dependent** (Phase 4–6) |
| **Dispatch & delivery summary** | *Missing* (`Order`, `Delivery`) | *Missing* (`deliveries.service`) | Counts by status (`PENDING_DISPATCH`, `IN_TRANSIT`, `DELIVERED` today) | `ADMIN`, `MANAGER`, `DISPATCHER` | `0` | **Dependent** (Phase 6–7: Sales & Delivery) |
