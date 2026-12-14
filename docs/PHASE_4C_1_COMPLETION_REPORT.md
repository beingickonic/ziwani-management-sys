# Phase 4C.1 Completion Report — Schema & Shared Validation

**Date:** 2026-12-14  
**Stage:** Phase 4C.1 — Database Schema, Additive Prisma Migration & Shared Validation  
**Status:** Complete (awaiting independent review before Phase 4C.2)  
**Baseline:** Branch `main`, tag `v1.0.0-dev` preserved; no commits or tags created; no cart/order/payment/delivery APIs or UI implemented.

---

## 1. Summary of Implemented Scope

Derrick Muriithi explicitly approved all eight owner decisions in `docs/PHASE_4C_OWNER_DECISIONS.md` alongside the corrected stock lifecycle (physical deduction at `DISPATCHED` / verified farm-gate handover), separate order/payment lifecycles, `PARTIALLY_REFUNDED` payment status, transactional reservation-expiry enforcement, and payment-method-specific reservation TTLs.

### Prisma Schema & Additive Migration (`server/prisma/`)
- **Migration Applied:** `20261214191822_add_customer_ordering_and_fulfilment` (`11` migrations total, up to date).
- **Updated Existing Models:**
  - `User`: added `codApproved Boolean @default(false)` and Phase 4C relations.
  - `Product`: added `reservedUnits Int @default(0)` (`0 <= reservedUnits <= availableUnits`) and relations to `CartItem`, `OrderItem`, and `StockReservation`.
  - `ProductAllocationMovement`: added optional `orderId Int?` (indexed, `onDelete: Restrict`) to link physical dispatch consumption (`DEALLOCATE_OUT`) and verified return (`ALLOCATE_IN`) movements directly to `Order` without duplicating the stock ledger.
- **Added 10 New Models (all restrictive FKs on financial, stock, and order history):**
  - `Cart` (`userId` unique) & `CartItem` (`@@unique([cartId, productId])`)
  - `DeliveryZone` (`name` unique, `feeMinor` integer minor units, `isActive`)
  - `Order` (`orderNumber` unique, `idempotencyKey` unique, `status`, `paymentStatus`, `fulfilmentMethod`, `paymentMethod`, `subtotalMinor`, `deliveryFeeMinor`, `totalMinor`, `reservationExpiresAt`, timestamps/reasons)
  - `OrderItem` (`@@unique([orderId, productId])`, immutable price/SKU/unit snapshots)
  - `StockReservation` (`@@unique([orderId, productId])`, `ACTIVE | RELEASED | FULFILLED | EXPIRED`, `expiresAt`, `releasedAt`, `fulfilledAt`)
  - `OrderStatusHistory` (immutable status transition audit trail)
  - `PaymentTransaction` (`externalRef` unique, `checkoutRequestId` unique, `idempotencyKey` unique, `PENDING | VERIFIED | FAILED | REVERSED`)
  - `Refund` (`externalRef` unique, `idempotencyKey` unique, `REQUESTED | APPROVED | PROCESSED | FAILED`)
  - `Delivery` (`orderId` unique, `driverId`, `assignedById`, `status`, `recipientName`, `deliveredAt`, `proofNotes`, `failureReason`)

### Shared Constants, Types, Helpers & Validators (`shared/src/`)
- **`shared/src/constants.ts`**: Added `ORDER_STATUSES`, `PAYMENT_STATUSES` (including `PARTIALLY_REFUNDED`), `FULFILMENT_METHODS`, `PAYMENT_METHODS`, `PAYMENT_TRANSACTION_STATUSES`, `REFUND_STATUSES`, `STOCK_RESERVATION_STATUSES`, `DELIVERY_STATUSES`.
- **`shared/src/orderingUnits.ts`** (exported via `shared/src/index.ts`):
  - `computeReservationExpiresAt`: `MPESA_STK` = 45 min, `MPESA_MANUAL`/`BANK_TRANSFER`/`FARM_COLLECTION + CASH` = 24h, `FARM_DELIVERY + CASH` (approved COD) = `null`.
  - `deriveOrderPaymentStatus`: derives `UNPAID` | `PARTIALLY_PAID` | `PAID` | `PARTIALLY_REFUNDED` | `REFUNDED` strictly from verified payments and processed refunds.
  - `computeUnreservedSellableUnits`: `availableUnits - reservedUnits` with invariant bounds checks.
- **`shared/src/types.ts`**: Added `CartItemDetail`, `CartSummary`, `DeliveryZoneItem`, `OrderItemDetail`, `StockReservationItem`, `OrderStatusHistoryItem`, `PaymentTransactionItem`, `RefundItem`, `DeliveryItem`, `OrderSummary`, `OrderDetail`.
- **`shared/src/validators.ts`**: Added `.strict()` Zod schemas (`cartUpsertItemSchema`, `createDeliveryZoneSchema`, `updateDeliveryZoneSchema`, `createOrderSchema`, `orderListQuerySchema`, `cancelOrderSchema`, `updateOrderStatusSchema`, `recordPaymentAttemptSchema`, `verifyManualPaymentSchema`, `createRefundSchema`, `recordDeliveryProofSchema`, `failDeliverySchema`) rejecting non-integer money/quantities and client-supplied trusted fields (`status`, `paymentStatus`, `totalMinor`, `verifiedById`).

### Automated Tests
- **`shared/src/phase4c.test.ts`**: 5 tests covering enums, payment-method TTLs, `deriveOrderPaymentStatus` (incl. `PARTIALLY_REFUNDED`), reservation invariants, and `.strict()` Zod rejection of tampered fields.
- **`server/tests/phase4c1-models.test.ts`**: Integration test on isolated `test.db` verifying all 10 new models, `Product.reservedUnits = 0`, unique constraints, and restrictive FK delete protection.

---

## 2. Verification Results

| Check | Command | Exit Code / Result |
|---|---|---|
| Prisma validation & status | `cd server; npx prisma validate; npx prisma migrate status` | Exit `0` — schema valid, `11` migrations up to date |
| Prisma Client types | `node_modules/.prisma/client/index.d.ts` | Generated (`DeliveryZone`, `StockReservation`, `PaymentTransaction`, etc. present); note `prisma generate` engine DLL rename hit Windows `EPERM` due to host dev server lock, while `.d.ts` types updated cleanly |
| TypeScript typecheck | `npm run typecheck` (`shared`, `server`, `client`) | Exit `0` — `0` errors |
| Production build | `npm run build` (`client`) | Exit `0` |
| Full automated test suite | `npm test` | Exit `0` — **217/217 passed**, `0` failed, `0` skipped across `42` files (`shared`: 25/25 in 7 files; `server`: 124/124 in 20 files; `client`: 68/68 in 15 files) |
| Development DB preservation | Read-only check vs `scratch/dev.db.pre-4c1-20261214.bak` (`528,384` bytes, SHA-256 `02FCEE236ED37D4981529D16A28F565263CA7B8C655AF70BCE2B6585A67C36DC`) | `EXISTING_TABLES_CHECKED=27 DIFFS=1` (`_prisma_migrations 10 -> 11`), `NEW_TABLES=10 NEW_TABLE_ROWS=0`; **0 data changes across all 26 existing application tables** |

---

## 3. PostgreSQL Concurrency Note (Carried Forward for Phase 4C.2)

SQLite tests do not prove PostgreSQL `READ COMMITTED` safety. In Phase 4C.2 onward, PostgreSQL deployment will require explicit row-level locking (`SELECT ... FOR UPDATE`) or `IsolationLevel.Serializable` on `Product`, `Order`, `StockReservation`, and `PaymentTransaction` during concurrent checkout, expiry/release, payment callbacks, and dispatch consumption.
