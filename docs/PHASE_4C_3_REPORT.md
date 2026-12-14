# Ziwani Management System — Phase 4C.3 Completion Report

**Phase:** 4C.3 — Customer Shopping Experience (Trimmed Catalogue, Cart, Checkout, Manual M-Pesa Payment Reporting, My Orders & Customer Home)  
**Date:** 2026-12-15  
**Schema Changes:** None (`11` existing migrations preserved)  
**Database Backup:** `server/prisma/dev.db.backup-2026-12-15` (SHA-256 `2A98BA11B300657B526B895BC3CE26E6A651E7AFA50A34AED53CB319C9FA548E`)

---

## 1. Test Evidence & Regression Confirmation (Item A)

- **No existing test was removed, skipped, or weakened.**
- `server/tests/orders.test.ts` grew from **7 tests** (pre-4C.3) to **18 tests** (11 dedicated tests added for Phase 4C.3):
  1. `blocks customer cancellation after farm confirmation (CONFIRMED) with 409`
  2. `blocks customer cancellation after a payment is reported (PENDING with externalRef) with 409`
  3. `allows customer cancellation for an unpaid, unconfirmed order and releases reservation`
  4. `rejects duplicate M-Pesa code with generic 409 message without leaking other customers`
  5. `limits each order to 3 PENDING payment reports and rejects the 4th with 409`
  6. `stores reported amount as submitted and leaves Order.paymentStatus unchanged`
  7. `rejects report-payment on non-MPESA_MANUAL orders with 400`
  8. `writes masked audit log entries (last 4 chars only) on both report-payment success and failure`
  9. `replays report-payment idempotently on same idempotencyKey`
  10. `returns 404 when a customer attempts to read or report payment on another customer order`
  11. `sets hasReportedPayment to true on OrderSummary after a payment report`
- Client tests added/updated:
  - `client/src/pages/CustomerCataloguePage.test.tsx` (5 tests): trimmed catalogue, category chips, search shown when `> 12` products, cart add + error handling (`409` -> `"We cannot supply that quantity right now."`), product detail without SKU, and `CartPage` quantity update, item removal, and empty-cart state.
  - `client/src/pages/OrdersAndCheckout.test.tsx` (3 new tests):
    1. `displays 45000 minor units as KSh 450, validates checkout fields, and uses one idempotencyKey per attempt`
    2. `renders every order status and payment status label including hollow Part paid and Expired helper text`
    3. `uppercases M-Pesa code, validates 10-char format, hides Cancel after report, and supports cancel dialog when unpaid`
  - `client/src/pages/HomePage.test.tsx` (4 tests): updated `HomePage` tests for `"Shop products"` CTA, active orders, `"Needs your attention"` banner, and error/retry/empty states.

---

## 2. Status Mapping & Payment Methods (Items B, C, D)

- **Shared Status Mapping (`client/src/features/catalogue/orderStatusLabels.ts` & `StatusDot.tsx`):**
  - `PENDING_PAYMENT` → `Requested` (`amber`)
  - `CONFIRMED`, `PREPARING`, `READY_FOR_DISPATCH` → `Confirmed` (`green`)
  - `DISPATCHED` → `Dispatched` (`amber`)
  - `DELIVERED`, `COMPLETED` → `Delivered` (`green`)
  - `EXPIRED` → `Expired` (`grey`, helper text: `"This order was not paid in time"`)
  - `CANCELLED` → `Cancelled` (`grey`)
  - `REFUNDED` → `Refunded` (`grey`)
  - Payment status: `Paid` (`green`), `Reported` (`amber`), `Part paid` (`amber`, hollow dot), `Unpaid` (`grey`), `Refunded` (`grey`).
- **Payment Deadline (Item C):** `OrderSummary.reservationExpiresAt` and `OrderDetail.reservationExpiresAt` are rendered as `"Pay by <dd/mm/yyyy, HH:mm>"` on checkout confirmation and order detail while `PENDING_PAYMENT` & `UNPAID`, and `"Expired — This order was not paid in time."` once passed or `EXPIRED`.
- **Supported Server Methods vs Checkout UI (Item D):** Server `createOrderSchema` supports `fulfilmentMethod` (`FARM_COLLECTION`, `FARM_DELIVERY`) and `paymentMethod` (`MPESA_STK`, `MPESA_MANUAL`, `BANK_TRANSFER`, `CASH` with `codApproved`). Phase 4C.3 Checkout exposes **only** `Delivery` (`FARM_DELIVERY`) / `Farm pickup` (`FARM_COLLECTION`) and `Manual M-Pesa` (`MPESA_MANUAL`).

---

## 3. Verification Summary

- **`npm run typecheck`:** Passed (`0` errors across `shared`, `server`, `client`).
- **`npm test`:** **243/243 passed** (`0` failed, `0` skipped):
  - `@ziwani/shared`: `7/7` files, `25/25` tests passed.
  - `@ziwani/server`: `21/21` files, `144/144` tests passed (`orders.test.ts`: `18/18`).
  - `@ziwani/client`: `16/16` files, `74/74` tests passed.
- **`npm run build`:** Passed (`tsc -p tsconfig.json && vite build`, `4.10s`).
- **`dev.db` Preservation:** Checked against `server/prisma/dev.db.backup-2026-12-15`; only host-webapp login/audit rows (`AuditLog` 39→43, `LoginAttempt` 64→66, `User` 4→4) changed, with `0` diffs across all cart/order/product/farm tables.
- **Not Verified Live (Browser):** Live Chrome rendering, interactive checkout double-click, and `390px`/`360px` overflow checks were not executed because Chrome remote debugging (`DevToolsActivePort`) is unavailable on this host.
