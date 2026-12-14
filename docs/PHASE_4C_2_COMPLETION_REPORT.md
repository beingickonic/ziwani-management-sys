# Ziwani Management System — Phase 4C.2 Completion Report

**Phase:** 4C.2 — Cart, Order Creation & Stock Reservation Backend  
**Status:** Complete & Verified  
**Date:** 2026-12-14  
**Git Baseline:** Branch `main`, release tag `v1.0.0-dev` preserved (no commits or tags created)  
**Database Backup:** `scratch/dev.db.pre-4c2-20261214.bak` (696,320 bytes, SHA-256 `10FD02FE76E50333A8EDCAD2FFE27BCA4537B590FF87EE0C8ABBDBBF418759D4`)

---

## 1. Scope Implemented

Phase 4C.2 delivers the backend services, REST routes, stock-reservation concurrency safeguards, and integration tests for customer carts, delivery zones, atomic order checkout, reservation TTL expiry, order retrieval, and Phase 4C.2-scoped lifecycle transitions:

- **Cart Service & Routes (`server/src/services/cart.service.ts`, `server/src/routes/cart.routes.ts`):**
  - `GET /api/cart` — customer-scoped cart summary with server-computed prices and live availability badges.
  - `PUT /api/cart/items` — validates active/visible product, checks sellable stock (`availableUnits - reservedUnits + overdueUnits`), and never reserves stock.
  - `DELETE /api/cart/items/:productId` and `DELETE /api/cart` — removes items or clears cart.
- **Delivery Zones & Orders Service & Routes (`server/src/services/order.service.ts`, `server/src/routes/orders.routes.ts`):**
  - `GET /api/delivery-zones`, `POST /api/delivery-zones`, `PATCH /api/delivery-zones/:id`.
  - `POST /api/orders` — atomic checkout (`checkoutCustomerOrder`):
    - Enforces active `CUSTOMER` account and `codApproved` requirement for `CASH` + `FARM_DELIVERY`.
    - Reaps overdue reservations (`expireOverdueReservationsInTx`) inside the checkout transaction before checking sellable stock.
    - Reads product prices and delivery zone fees exclusively from the database (ignores client prices/totals), creating immutable `OrderItem` snapshots.
    - Reserves stock with atomic compare-and-swap (`where: { id, availableUnits, reservedUnits }`) and creates `ACTIVE` `StockReservation` rows without mutating `Product.availableUnits`.
    - Sets method-specific `reservationExpiresAt` (`+45 min` `MPESA_STK`, `+24h` `MPESA_MANUAL` / `BANK_TRANSFER` / `FARM_COLLECTION + CASH`, `null` for `FARM_DELIVERY + CASH` / approved COD).
    - Enforces `idempotencyKey` uniqueness and returns `409 Conflict` on any payload mismatch (including delivery zone, address, phone, notes, fulfilment/payment method, or canonicalized cart items/quantities).
    - Clears the customer's cart inside the same transaction so failed checkouts never clear the cart.
  - `POST /api/orders/expire-reservations` — ADMIN/MANAGER endpoint to expire overdue `PENDING_PAYMENT` orders and release `reservedUnits` idempotently.
  - `GET /api/orders/mine`, `GET /api/orders/mine/:id` — customer-scoped order history and detail (IDOR-protected).
  - `POST /api/orders/mine/:id/cancel` — customer self-cancellation any time before `PREPARING` (`PENDING_PAYMENT` or `CONFIRMED` orders; releases `StockReservation`s and decrements `Product.reservedUnits` without creating physical `ProductAllocationMovement`s).
  - `GET /api/orders`, `GET /api/orders/:id` — internal order listing and detail (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER` — read-only for `WORKER` and `DISPATCHER` in Phase 4C.2; `DRIVER` returns `403` until delivery workflows are built).
  - `PATCH /api/orders/:id/status` — Phase 4C.2-scoped status transitions (`ADMIN` and `MANAGER` only: `PENDING_PAYMENT -> CANCELLED`, `CONFIRMED -> PREPARING | CANCELLED`, `PREPARING -> READY_FOR_DISPATCH | CANCELLED`, `READY_FOR_DISPATCH -> CANCELLED`) with `OrderStatusHistory` and `AuditLog` entries.
- **Product Ledger & Reconciliation Integration (`server/src/services/product.service.ts`):**
  - `toCatalogueItem` derives sellable availability from `availableUnits - reservedUnits`.
  - `applyProductMovement` (`delta < 0`) prevents deallocations or downward adjustments from reducing `availableUnits` below `reservedUnits`.
  - `reconcileProductBalances` verifies both `Product.availableUnits === SUM(ProductAllocationMovement.quantityDeltaUnits)` and `Product.reservedUnits === SUM(ACTIVE StockReservation.quantityUnits)`.
- **Route Mounting (`server/src/routes/index.ts`):** Mounted `/api/cart`, `/api/delivery-zones`, `/api/orders`.
- **Test Harness & Integration Tests (`server/tests/helpers.ts`, `server/tests/orders.test.ts`):**
  - Updated `resetDb()` to clean all Phase 4C tables in FK-safe order.
  - Added 7 comprehensive integration, idempotency, deadline, cancellation-race, and concurrency tests in `server/tests/orders.test.ts`.

---

## 2. RBAC Matrix

| Endpoint Group | ADMIN | MANAGER | DISPATCHER | DRIVER | WORKER | CUSTOMER | Unauth |
|---|---|---|---|---|---|---|---|
| `/api/cart*` | 403 | 403 | 403 | 403 | 403 | 200 | 401 |
| `GET /api/delivery-zones` | 200 | 200 | 200 | 403 | 403 | 200 (active only) | 401 |
| `POST/PATCH /api/delivery-zones` | 201/200 | 201/200 | 403 | 403 | 403 | 403 | 401 |
| `POST /api/orders`, `/api/orders/mine*` | 403 | 403 | 403 | 403 | 403 | 201/200 | 401 |
| `GET /api/orders`, `GET /api/orders/:id` | 200 | 200 | 200 | 403 | 200 (read-only) | 403 | 401 |
| `PATCH /api/orders/:id/status` | 200 | 200 | 403 | 403 | 403 | 403 | 401 |
| `POST /api/orders/expire-reservations` | 200 | 200 | 403 | 403 | 403 | 403 | 401 |

---

## 3. Verification Results

All checks ran against the isolated `test.db` and current codebase after the final edit:

| Check | Command | Result |
|---|---|---|
| Prisma validation & migrations | `npx prisma validate`, `npx prisma migrate status` | Passed (`11` migrations up to date) |
| Full test suite | `npm test` | **221/221 passed** (`0` failed, `0` skipped) |
| — Shared tests | `npm run test -w shared` | `7/7` files, `25/25` tests passed |
| — Server tests | `npm run test -w server` | `21/21` files, `128/128` tests passed (`orders.test.ts`: `4/4`) |
| — Client tests | `npm run test -w client` | `15/15` files, `68/68` tests passed |
| TypeScript check | `npm run typecheck` | Passed (`0` errors across `shared`, `server`, `client`) |
| Production client build | `npm run build` | Passed (`vite build` succeeded) |
| `dev.db` integrity check | Compared against `scratch/dev.db.pre-4c2-20261214.bak` | `37` tables checked; `0` diffs on cart/orders/products (`3` host-webapp diffs on `AuditLog`, `EggCollection`, `LoginAttempt`) |

---

## 4. Concurrency Notes & Remaining Scope

- **Verified SQLite Behavior vs PostgreSQL Limitations:** On SQLite, checkout uses atomic compare-and-swap (`updateMany` matching `id`, `availableUnits`, and `reservedUnits`) with `SQLITE_BUSY` retry (`runWithLockRetry`) so concurrent requests cannot oversell. However, SQLite tests do **not** prove PostgreSQL `READ COMMITTED` safety. Before PostgreSQL deployment, explicit row locking (`SELECT ... FOR UPDATE` ordered by `productId ASC`, `FOR UPDATE SKIP LOCKED` on expiry) or `IsolationLevel.Serializable` must be added for product reservation balances, multi-product checkout, order cancellation/release, reservation expiry, and idempotent order creation.
- **Deferred to Subsequent Phases:**
  - **Phase 4C.3:** Manual payment verification, M-Pesa STK/Daraja integration, and refunds.
  - **Phase 4C.4+:** Dispatch physical stock consumption (`OUT_FOR_DELIVERY` / farm-gate handover), driver delivery workflows, and Customer/Admin ordering UIs.
