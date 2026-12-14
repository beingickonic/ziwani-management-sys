# Phase 4C.1 Pre-Implementation Decision Review

**Date:** 2026-12-14  
**Scope:** Decision review and architecture verification prior to Phase 4C.1 (Schema & Shared Validation).  
**Status:** Approved by owner (Derrick Muriithi, 2026-12-14); **Phase 4C.1 Schema & Shared Validation complete** (`20261214191822_add_customer_ordering_and_fulfilment`). Phase 4C.2 NOT started.  
**Baseline:** Branch `main`, tag `v1.0.0-dev` intact; zero application code, schema, migration, dependency, or database changes.

---

## 1. Executive Recommendation

1. **Owner Decisions:** All 8 business decisions in `docs/PHASE_4C_OWNER_DECISIONS.md` remain **RECOMMENDED — OWNER APPROVAL REQUIRED** (none are owner-approved yet). Decisions **#1–#8** require explicit approval from Derrick before Phase 4C.1 schema migration.
2. **Corrected Stock Consumption Timing:** Physical stock (`Product.availableUnits` + `ProductAllocationMovement`) is consumed at **dispatch (`DISPATCHED`) for deliveries or verified farm-gate handover (`DELIVERED` for `FARM_COLLECTION`)** — NOT delayed until delivery confirmation. Failed deliveries keep stock consumed until physically returned, inspected, and explicitly re-allocated (`ALLOCATE_IN`) for accepted resaleable units only.
3. **Order & Payment Separation:** Keep `Order.status` strictly separate from `Order.paymentStatus` (derived from `VERIFIED` `PaymentTransaction` minus `PROCESSED` `Refund`), with payment-method-specific reservation TTLs rather than a blanket 45-minute expiry.

---

## 2. Review of All Eight Owner Decisions

| # | Decision Question | Options | Operational & Technical Consequences | Recommended Default & Rationale | Status |
|---|---|---|---|---|---|
| 1 | **Payment Before vs After Stock Reservation** | A) Reserve at checkout with payment-method-specific TTL; B) Reserve indefinitely; C) Reserve only after payment | **A** protects paying buyers from overselling while matching real payment settlement windows (fast M-Pesa STK vs slower bank verification vs COD). **B** starves inventory; **C** risks overselling during checkout. | **Reserve at checkout with method-specific TTLs: 45 min (M-Pesa STK), 24h (Manual Bank/M-Pesa & Farm Pickup), no short payment TTL (approved COD)**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 2 | **Cash on Delivery / Farm Collection Policy** | A) Prepay only; B) Farm Collection (Prepay or Pay on Pickup) + Delivery (Prepay, COD for approved customers); C) Open COD for all | **B** fits Kenyan poultry buyers while limiting failed-delivery losses on perishable goods. **C** exposes the farm to unverified COD refusals. | **Farm Collection (Prepay or Pay on Pickup) + Delivery (Prepay M-Pesa/Bank, or COD only when approved by ADMIN/MANAGER)**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 3 | **Delivery Zones & Fee Schedule** | A) Admin-configured `DeliveryZone` flat-rate table + free Farm Collection; B) Free delivery; C) Driver-quoted fees | **A** enables server-computed `deliveryFeeMinor` without price tampering. **B** hurts margins; **C** breaks total validation. | **Admin/Manager-configured `DeliveryZone` fee table + free Farm Gate Collection**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 4 | **Partial Fulfilment Policy** | A) All-or-nothing reservation at checkout; B) Silent partial shipping | **A** guarantees `Order.totalMinor` matches delivered goods; post-confirmation shortfalls require explicit cancellation or customer-approved adjustment + refund. **B** causes invoice/payment disputes. | **All-or-nothing reservation at checkout; explicit cancellation/refund on post-confirmation shortfall**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 5 | **Cancellation & Refund Window** | A) Customer self-cancel before `PREPARING`; B) Self-cancel anytime before `DELIVERED`; C) Staff-only cancel | **A** lets customers cancel unpaid/unpacked orders while protecting perishable goods once packing/dispatch starts. | **Customer may self-cancel before `PREPARING`; once `PREPARING` or later, only `ADMIN`/`MANAGER` may cancel (and `ADMIN` processes refunds)**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 6 | **M-Pesa Integration Timing** | A) Manual M-Pesa/Bank/Cash first, Daraja STK Push next; B) Block ordering until Daraja production | **A** delivers working order/payment workflows immediately without waiting for Safaricom Daraja credentials/callback approval. | **Stage manual M-Pesa Till/Paybill reference + Bank + Cash in Phase 4C.4, then automated Daraja STK Push & callbacks in Phase 4C.5**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 7 | **Proof of Delivery (POD) Requirement** | A) Require recipient name + timestamp/notes; B) Status click only; C) Mandatory photo upload | **A** provides accountability without requiring file-upload storage infrastructure in Phase 4C.1. | **Require `recipientName`, `deliveredAt`, and optional `proofNotes` recorded by `DRIVER` (or `ADMIN`/`MANAGER` at farm gate)**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |
| 8 | **Order Preparation Role (`WORKER` vs `MANAGER`)** | A) `ADMIN`/`MANAGER`/`DISPATCHER` manage workflow, `WORKER` read-only; B) `WORKER` can pack | **A** preserves least-privilege operational boundaries until house/task assignment accountability exists. | **`ADMIN`, `MANAGER`, and `DISPATCHER` manage order workflow; `WORKER` remains read-only (or excluded from financial/refund actions)**. | **RECOMMENDED — OWNER APPROVAL REQUIRED** |

---

## 3. Stock Quantity Definitions, Invariants & Lifecycle

- **Exact Quantity Definitions:**
  - `Product.availableUnits`: Physical/allocated saleable stock currently on hand at the farm (`>= 0`). Always equals `SUM(ProductAllocationMovement.quantityDeltaUnits)`.
  - `Product.reservedUnits`: Total units currently held across `StockReservation` rows with `status = 'ACTIVE'` (`0 <= reservedUnits <= availableUnits`).
  - **Unreserved sellable quantity:** `Product.availableUnits - Product.reservedUnits` (`>= 0`).
  - **Reserved quantity:** `Product.reservedUnits` (held for pre-dispatch/pre-handover orders).
  - **Dispatched/consumed quantity:** Units whose `StockReservation` transitioned `ACTIVE -> FULFILLED` at dispatch/handover and recorded a corresponding negative `ProductAllocationMovement`.
- **Post-Transaction Invariants:**
  1. `Product.availableUnits === SUM(ProductAllocationMovement.quantityDeltaUnits)`
  2. `Product.reservedUnits === SUM(StockReservation.quantityUnits WHERE status = 'ACTIVE')`
  3. `0 <= Product.reservedUnits <= Product.availableUnits`
  4. Reservations and reservation releases **never** create `ProductAllocationMovement` records.
- **Corrected Stock Lifecycle:**
  - **ACTIVE Reservation (Checkout):** Verify `availableUnits - reservedUnits >= qty`, increment `Product.reservedUnits`, create `StockReservation(status: 'ACTIVE')`. Physical stock unchanged.
  - **Reservation Release (Pre-dispatch cancel or TTL expiry):** Conditional `updateMany` (`WHERE status = 'ACTIVE'` → `'RELEASED'` / `'EXPIRED'`); decrement `Product.reservedUnits` only if `count === 1` (prevents duplicate release). Physical stock unchanged.
  - **Dispatch / Farm-Gate Handover (`DISPATCHED` or Collection handover):** Conditional `updateMany` (`WHERE status = 'ACTIVE'` → `'FULFILLED'`), decrement `Product.reservedUnits`, decrement `Product.availableUnits`, and write one immutable `DEALLOCATE_OUT` `ProductAllocationMovement` keyed by an order-handover `idempotencyKey` (prevents duplicate consumption).
  - **Failed Delivery After Dispatch:** Physical stock remains consumed (`availableUnits` already decremented) until returned goods are physically received and inspected at the farm.
  - **Verified Return:** Explicit `ADMIN`/`MANAGER` return-receiving action (with `idempotencyKey`) creates a separate `ALLOCATE_IN` `ProductAllocationMovement` **only for accepted resaleable units** (preventing duplicate return processing). Damaged, missing, or rejected returned goods are logged as non-resaleable loss and **never** added back to `Product.availableUnits`.

## 3A. Reservation Policy by Payment Method

| Payment / Fulfilment Method | Reservation Timing | Expiry / Hold Policy |
|---|---|---|
| **Prepaid M-Pesa (STK Push)** | At order submission | **45-minute TTL** (`reservationExpiresAt = now + 45m`); auto-released on expiry if unpaid. |
| **Manual Bank Transfer / Manual M-Pesa Ref** | At order submission | **Extended verification TTL (24 hours)** so `ADMIN`/`MANAGER` can verify statement/reference. |
| **Farm Collection (Pay-on-Pickup)** | At order submission | **Pickup-window TTL (24 hours / end of scheduled collection day)**; released if uncollected. |
| **Approved Cash-on-Delivery (COD)** | At order submission (requires `ADMIN`/`MANAGER` COD approval) | **No short payment-expiry TTL**; held until dispatch handover (`DISPATCHED`) or cancellation. |

---

## 4. Separate Order & Payment Lifecycles

- **Order Lifecycle (`Order.status`):** `PENDING_PAYMENT` → `CONFIRMED` → `PREPARING` → `READY_FOR_DISPATCH` → `DISPATCHED` → `DELIVERED` → `COMPLETED`, plus `EXPIRED`, `CANCELLED`, `REFUNDED`.
- **Payment Lifecycle (`Order.paymentStatus` + `PaymentTransaction` + `Refund`):**
  - `PaymentTransaction.status`: `PENDING` | `VERIFIED` | `FAILED` | `REVERSED`.
  - `Order.paymentStatus`: `UNPAID` | `PARTIALLY_PAID` | `PAID` | `REFUNDED` (derived strictly from `SUM(VERIFIED PaymentTransaction.amountMinor) - SUM(PROCESSED Refund.amountMinor)`).
  - **Operational Guarantees:**
    1. **Multiple payment attempts & partial payments:** Multiple `PaymentTransaction` rows can reference one `Order`; `FAILED` attempts do not corrupt `Order.paymentStatus`, and partial `VERIFIED` payments aggregate cleanly toward `Order.totalMinor`.
    2. **Duplicate callbacks & browser redirects:** `@unique` constraints on `checkoutRequestId`, `externalRef`, and `idempotencyKey` block duplicate credits; browser redirects **never** verify payment.
    3. **Verification & reconciliation:** Only authenticated Daraja callbacks or `ADMIN`/`MANAGER` manual verification set `VERIFIED`; reconciliation compares `Order.paymentStatus` against `VERIFIED` `PaymentTransaction` minus `PROCESSED` `Refund`.
    4. **Refunds & delivery:** `ADMIN`-only `Refund` records track money returned without silently altering stock; `DELIVERED`/`COMPLETED` require `paymentStatus === 'PAID'`.

---

## 5. PostgreSQL Concurrency Requirements

SQLite tests do **not** prove PostgreSQL `READ COMMITTED` safety. Before PostgreSQL deployment, the following operations must acquire explicit row-level locks (`SELECT ... FOR UPDATE`) or run under `IsolationLevel.Serializable`:
1. **Concurrent Order Checkout & Product Reservations:** Lock target `Product` rows (`ORDER BY productId ASC` to prevent deadlocks) before reading `availableUnits - reservedUnits`.
2. **Reservation Expiry & Cancellation Release:** Lock `Order` and `StockReservation` rows before transitioning `ACTIVE -> EXPIRED/RELEASED` and decrementing `Product.reservedUnits`.
3. **Payment Callback Processing:** Lock `PaymentTransaction` / `Order` rows and rely on unique constraints (`checkoutRequestId`, `externalRef`) so concurrent callbacks cannot double-credit `Order.paymentStatus`.
4. **Stock Consumption & Reversal:** Lock `Product` and `StockReservation` rows when transitioning `ACTIVE -> FULFILLED` and writing `ProductAllocationMovement` so `balanceBeforeUnits` / `balanceAfterUnits` remain exact.

---

## 6. Proposed Phase 4C.1 Schema Scope

Additive-only Prisma models and fields (no destructive changes to existing 26 tables):
- `Product`: add `reservedUnits Int @default(0)`.
- `Cart` & `CartItem` (`userId` unique, `productId`, `quantityUnits`).
- `DeliveryZone` (`name`, `feeMinor`, `isActive`).
- `Order` (`orderNumber` unique, `customerId`, `status`, `paymentStatus`, `fulfilmentMethod`, `deliveryZoneId?`, `deliveryAddress?`, `deliveryPhone?`, `subtotalMinor`, `deliveryFeeMinor`, `totalMinor`, `idempotencyKey` unique, `reservationExpiresAt?`, timestamps/reasons).
- `OrderItem` (immutable price/SKU/unit snapshots + `lineTotalMinor`).
- `StockReservation` (`orderId`, `productId`, `quantityUnits`, `status`, `expiresAt?`, `releasedAt?`, `fulfilledAt?`).
- `OrderStatusHistory` (immutable audit trail).
- `PaymentTransaction` (`orderId`, `method`, `status`, `amountMinor`, `externalRef?` unique, `checkoutRequestId?` unique, `idempotencyKey` unique, actor IDs).
- `Refund` (`orderId`, `paymentTransactionId`, `amountMinor`, `status`, `reason`, actor IDs).
- `Delivery` (`orderId` unique, `driverId?`, `assignedById?`, `status`, `scheduledDate?`, `dispatchedAt?`, `deliveredAt?`, `recipientName?`, `proofNotes?`, `failureReason?`).
- Shared TypeScript types, status constants, and Zod validation schemas in `shared/`.

---

## 7. Risks & Dependencies

- **Dependency on Owner Approval:** Decisions #1–#8 must be approved before Phase 4C.1 migration so schema fields (`DeliveryZone`, `reservationExpiresAt`, COD flags) reflect confirmed farm rules.
- **M-Pesa Daraja Dependency:** Automated STK Push (Phase 4C.5) depends on Safaricom Daraja credentials and public HTTPS callback hosting; manual verification (Phase 4C.4) decouples ordering from that external dependency.
- **PostgreSQL Locking Discipline:** Must be enforced in Phase 4C.2 services from day one.

---

## 8. Exact Questions Requiring Derrick's Approval

1. **Reservation TTL (#1):** Approve reserving stock at checkout with a **45-minute TTL** (auto-released if unpaid) for prepay orders?
2. **COD & Collection (#2):** Approve **Farm Collection (Prepay or Pay on Pickup)** and **Delivery (Prepay M-Pesa/Bank, with COD only for ADMIN/MANAGER-approved customers)**?
3. **Delivery Zones (#3):** Approve an **ADMIN/MANAGER-configured `DeliveryZone` flat-fee table** plus free Farm Gate Collection?
4. **Partial Fulfilment (#4):** Approve **all-or-nothing reservation at checkout** (requiring explicit cancellation or customer-approved adjustment + refund if a post-confirmation shortfall occurs)?
5. **Cancellation Window (#5):** Approve **customer self-cancellation only before `PREPARING`**, with `ADMIN`/`MANAGER` required once `PREPARING` or later?
6. **M-Pesa Staging (#6):** Approve **manual M-Pesa/Bank/Cash verification in Phase 4C.4 first**, followed by automated Daraja STK Push in Phase 4C.5?
7. **Proof of Delivery (#7):** Approve requiring **`recipientName`, `deliveredAt`, and optional `proofNotes`** for `DELIVERED` confirmation?
8. **Worker Role (#8):** Approve keeping **`WORKER` read-only** on order workflows (no payment, refund, or cancellation privileges)?
