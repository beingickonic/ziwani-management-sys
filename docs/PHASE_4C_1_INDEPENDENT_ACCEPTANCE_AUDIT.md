# Phase 4C.1 Independent Acceptance Audit — Schema & Shared Validation

**Audit Date:** 2026-12-14  
**Scope:** Strictly read-only independent acceptance audit of Phase 4C.1 (`server/prisma/schema.prisma`, `server/prisma/migrations/20261214191822_add_customer_ordering_and_fulfilment/migration.sql`, `shared/src/constants.ts`, `shared/src/types.ts`, `shared/src/validators.ts`, `shared/src/orderingUnits.ts`, `shared/src/index.ts`, `shared/src/phase4c.test.ts`, `server/tests/phase4c1-models.test.ts`, and generated Prisma Client runtime).  
**Audit Boundaries Observed:** Zero edits to application source code, Prisma schema, migrations, or `server/prisma/dev.db`; no dependencies installed; no Git commits or tags created; `v1.0.0-dev` preserved; Phase 4C.2 not started.

---

## 1. Executive Verdict

**ACCEPT** — All schema, additive migration, Prisma Client runtime, stock-reservation, order/payment separation, shared validation, regression, and database preservation criteria pass. Non-blocking transactional enforcement rules for Phase 4C.2 are documented below.

---

## 2. Prisma Schema & Migration Findings

- **Migration SQL Inspected (`migration.sql`, 342 lines):**
  - Creates 10 additive tables: `Cart`, `CartItem`, `DeliveryZone`, `Order`, `OrderItem`, `StockReservation`, `OrderStatusHistory`, `PaymentTransaction`, `Refund`, `Delivery`.
  - Redefines `Product` (`reservedUnits INTEGER NOT NULL DEFAULT 0`), `ProductAllocationMovement` (`orderId INTEGER` with `ON DELETE RESTRICT`), and `User` (`codApproved BOOLEAN NOT NULL DEFAULT false`) while copying all existing rows intact. No existing tables/columns were dropped or renamed, and no prior migrations were altered.
  - **Delete Policies:** `Cart` (`ON DELETE CASCADE` on `User`) and `CartItem` (`ON DELETE CASCADE` on `Cart`, `ON DELETE RESTRICT` on `Product`); all financial, stock, order, payment, refund, delivery, and history tables enforce `ON DELETE RESTRICT`.
  - **Unique Constraints & Indexes:** `Cart.userId`, `CartItem(cartId, productId)`, `DeliveryZone.name`, `Order.orderNumber`, `Order.idempotencyKey`, `OrderItem(orderId, productId)`, `StockReservation(orderId, productId)`, `PaymentTransaction.externalRef`, `PaymentTransaction.checkoutRequestId`, `PaymentTransaction.idempotencyKey`, `Refund.externalRef`, `Refund.idempotencyKey`, `Delivery.orderId`, plus query/expiry indexes (`Order_reservationExpiresAt_idx`, `StockReservation_status_expiresAt_idx`, `PaymentTransaction_orderId_status_idx`, `Refund_orderId_status_idx`, `Delivery_driverId_status_idx`).

---

## 3. Stock Reservation Integrity Findings

- **Invariants Supported:**
  - `Product.availableUnits = SUM(ProductAllocationMovement.quantityDeltaUnits)` (unchanged by reservations).
  - `Product.reservedUnits = SUM(StockReservation.quantityUnits WHERE status = 'ACTIVE')` (`0 <= reservedUnits <= availableUnits`).
  - `StockReservation` enforces `@@unique([orderId, productId])`, preventing duplicate reservation rows per product per order.
  - `ProductAllocationMovement` links to `Order` via `orderId` and enforces `idempotencyKey @unique`, supporting idempotent dispatch consumption (`DEALLOCATE_OUT`) and verified returns (`ALLOCATE_IN`).
- **Transactional Enforcement Required in Phase 4C.2 (Non-Blocking Schema Note):**
  - SQLite/Prisma DDL does not enforce `CHECK (reservedUnits >= 0 AND reservedUnits <= availableUnits)` at the table level; Phase 4C.2 must enforce this via atomic `updateMany` guards (`availableUnits - reservedUnits >= qty`) and conditional `StockReservation` transitions (`WHERE status = 'ACTIVE'`), plus `SELECT ... FOR UPDATE` / `IsolationLevel.Serializable` on PostgreSQL.

---

## 4. Order & Payment Integrity Findings

- `Order.status` (`10` approved states) is separate from `Order.paymentStatus` (`UNPAID`, `PARTIALLY_PAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`).
- Multiple `PaymentTransaction` attempts per `Order` are supported, with `@unique` constraints on `externalRef`, `checkoutRequestId`, and `idempotencyKey` preventing duplicate callback credits.
- `Refund` links to both `Order` and `PaymentTransaction` without modifying `StockReservation` or `Product.availableUnits`.
- `OrderStatusHistory` preserves immutable `(fromStatus, toStatus, actorId, reason, createdAt)` transitions.

---

## 5. Shared Validation Findings

- `shared/src/constants.ts`: Exposes all approved order, payment, fulfilment, transaction, refund, reservation, and delivery enums.
- `shared/src/orderingUnits.ts`:
  - `computeReservationExpiresAt` implements exact policy: `MPESA_STK` = `45` min; `MPESA_MANUAL` / `BANK_TRANSFER` / `FARM_COLLECTION + CASH` = `24` hours; `FARM_DELIVERY + CASH` (approved COD) = `null`.
  - `deriveOrderPaymentStatus` handles `UNPAID`, `PARTIALLY_PAID`, `PAID`, `PARTIALLY_REFUNDED`, and `REFUNDED`, and rejects negative/overflowing values.
  - `computeUnreservedSellableUnits` rejects negative values and `reservedUnits > availableUnits`.
- `shared/src/validators.ts`: Uses integer minor units (`Int`), positive integer quantities, and `.strict()` schemas on `cartUpsertItemSchema`, `createDeliveryZoneSchema`, `updateDeliveryZoneSchema`, `createOrderSchema`, `cancelOrderSchema`, `updateOrderStatusSchema`, `recordPaymentAttemptSchema`, `verifyManualPaymentSchema`, `createRefundSchema`, `recordDeliveryProofSchema`, and `failDeliverySchema`, rejecting unknown/tampered fields (`status`, `paymentStatus`, `totalMinor`, `verifiedById`).
- **Note:** COD eligibility (`User.codApproved === true`) must be enforced in Phase 4C.2 order creation service; `createOrderSchema` intentionally accepts `paymentMethod: 'CASH'` and delegates `User.codApproved` verification to the authenticated server service.

---

## 6. Prisma Client Generation Investigation

- **Root Cause of `EPERM`:** On Windows, `npx prisma generate` attempts to rename `query_engine-windows.dll.node.tmp*` over `query_engine-windows.dll.node`, which is held open in memory by the user's running host development server.
- **Runtime Verification (`scratch/audit-4c1-client.ts` against isolated `scratch/audit-4c1.db`):**
  - Inspected `node_modules/.prisma/client/index.js` and `index.d.ts`: both were updated with all 10 new models (`Cart`, `CartItem`, `DeliveryZone`, `Order`, `OrderItem`, `StockReservation`, `OrderStatusHistory`, `PaymentTransaction`, `Refund`, `Delivery`).
  - Executed `npx tsx scratch/audit-4c1-client.ts` against migrated `scratch/audit-4c1.db`: exited with `0` (`PRISMA_CLIENT_RUNTIME_OK: All 10 new models queried cleanly against isolated DB.`).
  - **Safe Procedure for Future Schema Changes:** If a future Prisma upgrade changes the engine binary version, stop the host dev server before running `npx prisma generate` to avoid stale DLL locks.

---

## 7. Regression, Typecheck, Build & Database Preservation

| Check | Result |
|---|---|
| Git branch & tag | `main`, `v1.0.0-dev` intact; no commits or tags created |
| Prisma validation & status | Exit `0` — schema valid, `11` migrations up to date |
| TypeScript (`shared`, `server`, `client`) | Exit `0` — `0` errors |
| Production build (`npm run build`) | Exit `0` |
| Full automated test suite (`npm test`) | Exit `0` — **217/217 passed**, `0` failed, `0` skipped across `42` files (`shared`: 25/25 in 7 files; `server`: 124/124 in 20 files; `client`: 68/68 in 15 files) |
| Isolated Prisma Client runtime test | Exit `0` — `PRISMA_CLIENT_RUNTIME_OK` across all 10 new models |
| Development DB preservation vs `scratch/dev.db.pre-4c1-20261214.bak` (`528,384` bytes, SHA-256 `02FCEE236ED37D4981529D16A28F565263CA7B8C655AF70BCE2B6585A67C36DC`) | `EXISTING_TABLES_CHECKED=27 DIFFS=3 NEW_TABLES=10 NEW_TABLE_ROWS=0`: `_prisma_migrations 10 -> 11`, plus `AuditLog 27 -> 29` and `LoginAttempt 59 -> 60` from active host webapp logins; **0 unexpected data changes** across all existing application tables and **0 rows** in the 10 new tables |

---

## 8. Findings Summary & Remediation Before Phase 4C.2

- **Critical / High:** None.
- **Medium (Design Carry-Forward for Phase 4C.2):** Enforce `availableUnits - reservedUnits >= qty`, `User.codApproved` check for COD delivery, `SUM(refunds) <= SUM(verifiedPayments)`, deterministic `idempotencyKey`s for dispatch/return `ProductAllocationMovement`s, and PostgreSQL `SELECT ... FOR UPDATE` / `Serializable` isolation in Phase 4C.2 services.
- **Low:** Windows `EPERM` on `query_engine-windows.dll.node` rename when host dev server is running (already-present `6.19.3` DLL and generated `index.js` work cleanly).
- **Audit Boundary Confirmation:** Zero implementation changes were made during this audit.
