# Ziwani Management System — Phase 4C.2 Targeted Remediation Report

**Date:** 2026-12-14  
**Status:** Complete & Verified  
**Recommendation:** **ACCEPT WITH LIMITATIONS** (PostgreSQL row-locking limitation documented for future PostgreSQL deployment)  
**Pre-Remediation Backup:** `scratch/dev.db.pre-4c2-remediation-20261214.bak` (SHA-256 `A690527BA3144EDCB5F74539FDFC62069514979A13DA587AB85260BF22FF9D41`)

---

## 1. Findings Remediated & Root Causes

| Finding | Root Cause | Resolution & Files Changed |
|---|---|---|
| **1. Order idempotency ignored delivery address, phone, notes, and cart items/quantities** | `assertOrderIdempotencyMatches` only checked `customerId`, `fulfilmentMethod`, `paymentMethod`, and `deliveryZoneId`, and did not compare current cart items on replay. | Updated `assertOrderIdempotencyMatches` and `checkoutCustomerOrder` (`server/src/services/order.service.ts`) to normalize and compare `deliveryZoneId`, `deliveryAddress`, `deliveryPhone`, `notes`, and canonicalized cart items (`productId:quantityUnits` sorted by `productId`). Identical replays (including empty-cart network retries and reordered identical items) return `200`; any mismatch returns `409 Conflict`. |
| **2. Cart summary and cart update handled overdue reservations differently** | `upsertCustomerCartItem` added back `overdueUnits` when computing unreserved stock, whereas `toCartSummary` only used `availableUnits - reservedUnits`. | Extracted read-only helper `getOverdueReservedUnitsMap` in `server/src/services/cart.service.ts` and used it consistently in `getCustomerCart`, `upsertCustomerCartItem`, and `removeCustomerCartItem` without mutating `Order` or `StockReservation` rows. |
| **3. Missing regression tests for idempotency, exact deadline, and cancellation races** | `server/tests/orders.test.ts` covered concurrent overselling, same-key replay, and concurrent expiry + checkout, but lacked tests for address/phone/notes/quantity idempotency conflicts, exact-deadline expiry, and cancel-vs-expiry races. | Added 3 new tests in `server/tests/orders.test.ts` (bringing `orders.test.ts` from 4 to 7 tests). Note: the initial run of test #7 failed (`400` instead of `200`) because the test called `GET /api/products/reconcile` instead of `POST /api/products/reconcile`; after correcting the test to `POST /api/products/reconcile`, all 7/7 tests passed. |
| **4. Completion report inaccuracies** | `docs/PHASE_4C_2_COMPLETION_REPORT.md` inaccurately described a 15-minute cancellation window, `+15 min` MPESA_STK TTL, `/api/orders/my*` paths, `DRIVER` read access, and `OUT_FOR_DELIVERY`/`DELIVERED`/`COMPLETED` transitions. | Corrected `docs/PHASE_4C_2_COMPLETION_REPORT.md` to match the actual code (`cancelCustomerOrder` status boundary before `PREPARING`, `+45 min` `MPESA_STK`, `/api/orders/mine*`, `WORKER` read-only / `DRIVER` `403`, `ADMIN`/`MANAGER` status transitions up to `READY_FOR_DISPATCH`), and clearly distinguished verified SQLite behavior from PostgreSQL limitations. |

---

## 2. Verification Outputs (Post-Remediation)

- **Prisma (`npx prisma validate`, `npx prisma migrate status`):** Passed (`11` migrations up to date).
- **Targeted `orders.test.ts`:** `7/7` tests passed (`exit code 0`).
- **Full Test Suite (`npm test`):** **224/224 passed** (`0` failed, `0` skipped, `exit code 0`):
  - `@ziwani/shared`: `7/7` files, `25/25` tests passed.
  - `@ziwani/server`: `21/21` files, `131/131` tests passed (`orders.test.ts`: `7/7`).
  - `@ziwani/client`: `15/15` files, `68/68` tests passed.
- **TypeScript (`npm run typecheck`):** Passed (`0` errors across `shared`, `server`, `client`).
- **Production Build (`npm run build`):** Passed (`vite build` succeeded).
- **Database Preservation:** `server/prisma/dev.db` compared against `scratch/dev.db.pre-4c2-remediation-20261214.bak` across all `37` tables showed **`0` diffs**.
- **Git State:** Branch `main`, tag `v1.0.0-dev` intact, zero commits or tags created.

---

## 3. Remaining Limitation (PostgreSQL Concurrency)

SQLite concurrency tests do **not** prove safety under PostgreSQL `READ COMMITTED`. Before deploying to PostgreSQL, explicit row locking (`SELECT ... FOR UPDATE` ordered by `productId ASC`, `FOR UPDATE SKIP LOCKED` for reservation expiry) or `IsolationLevel.Serializable` must be added for product reservation balances, multi-product checkout, order cancellation/release, reservation expiry, and idempotent order creation.
