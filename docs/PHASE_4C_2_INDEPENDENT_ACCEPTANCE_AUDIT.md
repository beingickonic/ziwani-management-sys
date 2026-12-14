# Ziwani Management System — Phase 4C.2 Independent Acceptance Audit

**Audit Date:** 2026-12-14  
**Scope:** Phase 4C.2 — Cart, Order Creation & Stock Reservation Backend  
**Audit Mode:** Strictly read-only code inspection + isolated `test.db` verification  

---

## 1. Executive Verdict

**VERDICT: ACCEPT WITH LIMITATIONS**

The actual Phase 4C.2 implementation in `server/src/services/cart.service.ts`, `server/src/services/order.service.ts`, `server/src/services/product.service.ts`, `server/src/routes/cart.routes.ts`, `server/src/routes/orders.routes.ts`, and `shared/src/orderingUnits.ts` satisfies the approved security, atomicity, stock-reservation, expiry, cancellation-boundary, and RBAC invariants.

Notably, the **15-minute self-cancellation window** flagged in the initial review is a **documentation inaccuracy** in `docs/PHASE_4C_2_COMPLETION_REPORT.md` — the actual implementation in `cancelCustomerOrder` (`server/src/services/order.service.ts:618-669`) enforces the approved status-based boundary (`PENDING_PAYMENT` or `CONFIRMED`, i.e., before `PREPARING`) with no 15-minute time limit.

Four non-blocking limitations and documentation/test-coverage gaps are documented in Section 12.

---

## 2. Cancellation Policy Discrepancy

- **Approved Policy:** `CUSTOMER` may cancel before `PREPARING`; once `PREPARING` or later, `ADMIN`/`MANAGER` must handle cancellation. No 15-minute deadline was authorized.
- **Actual Code (`server/src/services/order.service.ts:629-631`):**
  ```ts
  if (order.status !== 'PENDING_PAYMENT' && order.status !== 'CONFIRMED') {
    throw conflict(`Order cannot be self-cancelled once it is ${order.status}.`);
  }
  ```
  - `cancelCustomerOrder` enforces the exact approved status boundary (`PENDING_PAYMENT` or `CONFIRMED`) and does **not** enforce any 15-minute time window.
  - `docs/PHASE_4C_2_COMPLETION_REPORT.md` inaccurately described this as a "15-minute self-cancellation window" (and also misstated `/api/orders/my*` instead of `/api/orders/mine*`, `DRIVER` access on `GET /api/orders`, and `OUT_FOR_DELIVERY`/`DELIVERED`/`COMPLETED` transitions).
- **Reservation Release & Handover Protection:**
  - Both `cancelCustomerOrder` and `transitionOrderStatus(..., { toStatus: 'CANCELLED' })` guard the status update with `updateMany({ where: { id: order.id, status: ... } })` and call `releaseOrderReservationsInTx(tx, order.id, 'RELEASED', now)`.
  - `releaseOrderReservationsInTx` (`order.service.ts:241-270`) updates each `ACTIVE` `StockReservation` with `where: { id: res.id, status: 'ACTIVE' }` and decrements `Product.reservedUnits` only when `upd.count === 1`, preventing double-release.
  - `ALLOWED_4C2_TRANSITIONS` (`order.service.ts:671-676`) permits `ADMIN`/`MANAGER` cancellation up to `READY_FOR_DISPATCH`, and blocks cancellation of `DISPATCHED`, `DELIVERED`, `COMPLETED`, `CANCELLED`, and `EXPIRED` orders.

---

## 3. Cart Security Findings

Inspected `server/src/services/cart.service.ts` and `server/src/routes/cart.routes.ts`:
- **Ownership & Isolation (PASS):** `cartRouter.use(requireAuth, requireRole('CUSTOMER'))` rejects unauthenticated (`401`) and all non-customer roles (`403`). Every service function scopes `Cart` by `userId = req.auth!.user.id`. Cross-customer access is impossible.
- **Product Visibility & Validation (PASS):** `upsertCustomerCartItem` requires `isActive && isCustomerVisible` (`404` otherwise). `cartUpsertItemSchema` (`.strict()`) rejects client-supplied prices/fields and non-positive/non-integer `quantityUnits`. `removeCustomerCartItem` validates positive integer `productId`.
- **Pricing & Stock Non-Reservation (PASS):** `toCartSummary` calculates `lineTotalMinor` and `subtotalMinor` from database `Product.unitPriceMinor`. Cart CRUD never mutates `Product.reservedUnits` or `StockReservation`. Cart items are cleared only inside the successful `checkoutCustomerOrder` transaction (`order.service.ts:506`).
- **Minor Limitation:** `upsertCustomerCartItem` (`cart.service.ts:101-114`) counts `overdueUnits` when validating sellable stock, whereas `toCartSummary` (`cart.service.ts:41`) computes `p.availableUnits - p.reservedUnits` without `overdueUnits`, so `GET /api/cart` may briefly show `isAvailableForOrder: false` while an overdue reservation awaits reaping.

---

## 4. Checkout Transaction Findings

Inspected `checkoutCustomerOrder` (`server/src/services/order.service.ts:343-541`):
- **Server-Side Pricing & Snapshots (PASS):** `unitPriceMinor` and `DeliveryZone.feeMinor` are read inside the transaction from the database. `OrderItem` stores immutable snapshots (`skuSnapshot`, `nameSnapshot`, `saleUnitLabelSnapshot`, `unitPriceMinorSnapshot`, `lineTotalMinor`).
- **All-or-Nothing Atomicity (PASS):** All cart items are validated and reserved inside `prisma.$transaction`. Any failure (inactive product, insufficient stock, CAS conflict, invalid zone) rolls back the entire transaction — no partial `Order`, `OrderItem`, or `StockReservation` is created, and the cart is not cleared.
- **COD & Delivery Validation (PASS):** `CASH` + `FARM_DELIVERY` requires `customer.codApproved === true` (`403` otherwise). `FARM_DELIVERY` requires an existing, active `DeliveryZone`.
- **`availableUnits` Preservation (PASS):** Checkout increments `Product.reservedUnits` only and never reduces `Product.availableUnits`.

---

## 5. Stock & Reservation Integrity

Checked invariants across `order.service.ts` and `product.service.ts`:
- `Product.availableUnits = SUM(ProductAllocationMovement.quantityDeltaUnits)` — preserved (checkout/cancel/expiry never touch `availableUnits` or `ProductAllocationMovement`).
- `Product.reservedUnits = SUM(StockReservation.quantityUnits WHERE status = 'ACTIVE')` — enforced atomically in checkout, cancellation, and expiry, and verified in `reconcileProductBalances`.
- `0 <= Product.reservedUnits <= Product.availableUnits` — enforced by checkout CAS (`item.quantityUnits <= availableUnits - reservedUnits`), downward movement guard (`availableUnits >= dec + reservedUnits`), and reconciliation check.

---

## 6. Expiry & Idempotency

Inspected `shared/src/orderingUnits.ts:1-25` and `server/src/services/order.service.ts:272-355`:
- **TTL Policy (PASS):**
  - `MPESA_STK`: `45` minutes (`MPESA_STK_TTL_MINUTES = 45`).
  - `MPESA_MANUAL` / `BANK_TRANSFER`: `24` hours (`MANUAL_VERIFICATION_TTL_MINUTES = 1440`).
  - `FARM_COLLECTION + CASH`: `24` hours.
  - `FARM_DELIVERY + CASH` (approved COD): `null` (no short payment expiry).
- **Atomic Expiry (PASS):** `expireOverdueReservationsInTx` runs inside `checkoutCustomerOrder` and `POST /api/orders/expire-reservations`. It transitions `PENDING_PAYMENT` orders where `reservationExpiresAt <= now` using `updateMany` (`where: { id, status: 'PENDING_PAYMENT', reservationExpiresAt: { not: null, lte: now } }`), and calls `releaseOrderReservationsInTx` only when `ordUpd.count === 1`.
- **Idempotency Limitation (`order.service.ts:332-341`):** `assertOrderIdempotencyMatches` compares `customerId`, `fulfilmentMethod`, `paymentMethod`, and `deliveryZoneId`, but omits `deliveryAddress`, `deliveryPhone`, and `notes`.
- **Test Coverage Gaps:** `server/tests/orders.test.ts` tests concurrent overselling, same-key concurrent replay, and concurrent expiry + checkout, but does not yet include explicit tests for: same-key with a different payload (`409`), expiry at the exact deadline (`reservationExpiresAt === now`), or cancellation racing with reservation release.

---

## 7. Order Lifecycle & RBAC

Inspected `server/src/routes/orders.routes.ts` and `server/src/services/order.service.ts:671-745`:
- **Phase 4C.2 Transitions (PASS):** `ALLOWED_4C2_TRANSITIONS` allows only `PENDING_PAYMENT -> [CANCELLED]`, `CONFIRMED -> [PREPARING, CANCELLED]`, `PREPARING -> [READY_FOR_DISPATCH, CANCELLED]`, and `READY_FOR_DISPATCH -> [CANCELLED]`. Orders cannot be marked `OUT_FOR_DELIVERY`, `DELIVERED`, or `COMPLETED`, and `paymentStatus` cannot be set via order transitions.
- **RBAC (PASS):**
  - `CUSTOMER`: `/api/cart*`, `POST /api/orders`, `/api/orders/mine*`, `GET /api/delivery-zones` (active only); blocked (`403`) from internal order routes and status updates.
  - `WORKER`: read-only `GET /api/orders` and `GET /api/orders/:id`; blocked (`403`) from all mutations.
  - `DISPATCHER`: read-only `GET /api/orders`, `GET /api/orders/:id`, `GET /api/delivery-zones` in Phase 4C.2.
  - `DRIVER`: blocked (`403`) from all Phase 4C.2 order endpoints until delivery assignment workflows are built.
  - `ADMIN` / `MANAGER`: delivery zone CRUD, `POST /api/orders/expire-reservations`, and `PATCH /api/orders/:id/status`.
- **Audit & History (PASS):** Order creation, cancellation, expiry, and status transitions record `OrderStatusHistory` inside the transaction and `AuditLog` entries post-commit via `safeAudit`.

---

## 8. Product Ledger Regression

Inspected `server/src/services/product.service.ts:79-92, 652-670, 851-920`:
- Reservations create no `ProductAllocationMovement` rows.
- `applyProductMovement` (`delta < 0`) guards `availableUnits >= dec + product.reservedUnits` and `reservedUnits: product.reservedUnits`.
- `reconcileProductBalances` verifies `Product.reservedUnits === SUM(ACTIVE StockReservation.quantityUnits)` and `reservedUnits <= availableUnits`.
- `toCatalogueItem` derives customer availability badges from `availableUnits - reservedUnits` and never exposes exact stock or reservation counts.

---

## 9. PostgreSQL Concurrency Limitations

- Under PostgreSQL `READ COMMITTED`, `checkoutCustomerOrder` relies on optimistic compare-and-swap (`updateMany` matching `availableUnits` and `reservedUnits`) plus `runWithLockRetry` (which only retries SQLite lock/busy errors).
- Explicit `SELECT ... FOR UPDATE` row locking (ordered by `productId ASC`) or `IsolationLevel.Serializable` is **not** implemented. Under high-concurrency PostgreSQL workloads, simultaneous multi-product checkouts or concurrent stock adjustments can fail with `409 Conflict` rather than queuing on row locks, and `expireOverdueReservationsInTx` scans overdue orders without `FOR UPDATE SKIP LOCKED`.
- SQLite concurrency tests in `orders.test.ts` do not prove PostgreSQL `READ COMMITTED` safety.

---

## 10. Test, Typecheck & Build Evidence

### Independent Verification Run (2026-12-14)
- **Prisma (`npm exec --workspace=server -- prisma validate` & `migrate status`):** Passed — `11` migrations found, database schema up to date.
- **`npm test`:** **221/221 passed** (`0` failed, `0` skipped):
  - `@ziwani/shared`: `7/7` files, `25/25` tests passed.
  - `@ziwani/server`: `21/21` files, `128/128` tests passed (`tests/orders.test.ts`: `4/4` passed).
  - `@ziwani/client`: `15/15` files, `68/68` tests passed.
- **`npm run typecheck`:** Passed (`0` errors across `shared`, `server`, `client`).
- **`npm run build`:** Passed (`tsc -p tsconfig.json && vite build`, built in 8.06s).

### Prior Implementation Failure & Resolution Note
During Phase 4C.2 implementation, the initial `npm test` run failed on `tests/orders.test.ts:299` (`expected 400 to be 201`) because `upsertCustomerCartItem` checked `availableUnits - reservedUnits` without accounting for overdue un-reaped reservations (`reservationExpiresAt <= now`), rejecting the test's cart add before concurrent `expire-reservations` + checkout ran. Updating `upsertCustomerCartItem` (`cart.service.ts:101-114`) to add back `overdueUnits` resolved the failure without mutating orders/products, and all subsequent runs passed 221/221.

---

## 11. Database & Git Preservation

- **Git:** Branch `main`, tag `v1.0.0-dev` intact, zero unauthorized commits or tags.
- **`dev.db` vs `scratch/dev.db.pre-4c2-20261214.bak`:** Read-only comparison across all `37` tables showed `4` host-webapp activity diffs (`AuditLog` 32→36, `EggCollection` 0→1, `LoginAttempt` 60→62, `User` 4→4 rows) and **0 diffs** across `Cart`, `CartItem`, `DeliveryZone`, `Order`, `OrderItem`, `OrderStatusHistory`, `StockReservation`, `PaymentTransaction`, `Refund`, `Delivery`, `Product`, `ProductAllocationMovement`, and `EggCollectionAllocation`.

---

## 12. Required Remediation Before / During Phase 4C.3

1. **Correct `docs/PHASE_4C_2_COMPLETION_REPORT.md`:** Remove the erroneous "15-minute self-cancellation window" claim, fix `/api/orders/my*` → `/api/orders/mine*`, and align the RBAC/transition tables with `orders.routes.ts` and `order.service.ts`.
2. **Tighten `assertOrderIdempotencyMatches` (`order.service.ts:332-341`):** Include `deliveryAddress`, `deliveryPhone`, and `notes` in the idempotency payload comparison.
3. **Align `toCartSummary` (`cart.service.ts:41`):** Factor in overdue un-reaped reservations consistently with `upsertCustomerCartItem`.
4. **Expand `orders.test.ts`:** Add explicit tests for idempotency payload mismatch (`409`), exact-deadline expiry (`reservationExpiresAt === now`), and cancellation racing with reservation release.
5. **Document PostgreSQL Row-Locking Requirement:** Add `SELECT ... FOR UPDATE` (ordered by `productId ASC`) / `FOR UPDATE SKIP LOCKED` before PostgreSQL production deployment.
