# Phase 4C Architecture Plan — Customer Ordering & Farm Fulfilment

**Date:** 2026-12-14  
**Status:** Discovery & Architecture Planning Only (Implementation NOT authorized)  
**Baseline:** `v1.0.0-dev` + Phase 4B.3B accepted

---

## 1. Architecture Decisions (17 Required Decisions)

| # | Decision | Recommended Approach | Alternatives Considered | Advantages & Risks | Owner Confirmation |
|---|---|---|---|---|---|
| 1 | **Cart Persistence** | **Server-side DB `Cart` & `CartItem` scoped to `userId` (`CUSTOMER`)**; **never reserves stock**. | Browser `localStorage` only; anonymous session cart. | Multi-device recovery, strict account isolation, zero token/PII in `localStorage`. Revalidates live `isActive`, `isCustomerVisible`, `unitPriceMinor`, and `availabilityStatus` on every read/checkout. | Confirm |
| 2 | **Order Number Generation** | **Deterministic unique code `ZWN-YYYYMMDD-NNNN`** (or sequential DB sequence + random/check suffix) generated inside the order-creation transaction. | Raw autoincrement `id` only; UUIDs. | Human-readable for M-Pesa account references (`AccountReference`), phone support, and dispatch slips. | Confirm |
| 3 | **Order State Machine** | **10-state machine** (`PENDING_PAYMENT`, `CONFIRMED`, `PREPARING`, `READY_FOR_DISPATCH`, `DISPATCHED`, `DELIVERED`, `COMPLETED`, `CANCELLED`, `EXPIRED`, `REFUNDED`). | 17-state fine-grained machine. | Covers prepay, Pay-on-Pickup/COD, expiry, dispatch, POD, and refunds without redundant states. | Confirm |
| 4 | **Stock Reservation Strategy** | **Atomic `reservedUnits` column on `Product` + `StockReservation` rows** (`ACTIVE`, `RELEASED`, `FULFILLED`, `EXPIRED`). Sellable check: `availableUnits - reservedUnits >= qty`. Physical deduction occurs at **dispatch / farm-gate handover**, not delivery confirmation. | Deduct `availableUnits` at checkout or wait until `DELIVERED`. | Keeps `ProductAllocationMovement` strictly physical; reflects goods leaving the farm at dispatch while preventing double-selling. | Confirm |
| 5 | **Reservation Expiration** | **Payment-method-specific TTLs** (45 min for prepaid M-Pesa STK; 24h for manual bank/M-Pesa & Farm Pickup; no short payment TTL for approved COD), released lazily + sweep. | Blanket 45-min TTL for all methods. | Prevents premature expiry of bank transfers while protecting stock from abandoned STK checkouts. | Decision #1 |
| 6 | **Cancellation, Failed Delivery & Returns** | **Pre-dispatch cancel:** release `StockReservation` (`ACTIVE` -> `RELEASED`) and decrement `reservedUnits` (no physical movement). **Post-dispatch failed delivery:** stock stays consumed until physically returned & inspected; verified return creates a new `ALLOCATE_IN` movement for **accepted resaleable qty only** (damaged/missing qty never auto-restocked). | Auto-restock on failed delivery or wait until `DELIVERED` to deduct. | Zero ghost inventory; damaged/lost transit stock never silently becomes saleable. | Decision #5 |
| 7 | **Partial Fulfilment** | **All-or-nothing at checkout**; post-confirmation shortfalls require `ADMIN`/`MANAGER` cancellation or customer-approved adjustment + refund. | Silent partial shipping. | Prevents payment-to-delivery mismatches and disputes. | Decision #4 |
| 8 | **Payment Transaction Architecture** | **Separate `PaymentTransaction` ledger** (`PENDING`, `VERIFIED`, `FAILED`, `REVERSED`) linked to `Order`; `Order.paymentStatus` (`UNPAID`, `PARTIALLY_PAID`, `PAID`, `PARTIALLY_REFUNDED`, `REFUNDED`) derived from verified transactions and processed refunds. | Single boolean `isPaid` on `Order`. | Supports M-Pesa, Bank, Cash, retries, partial refunds, idempotent callbacks, and reconciliation without double-counting. | Approved (2026-12-14) |
| 9 | **M-Pesa Integration Readiness** | **Two-stage**: Phase 4C.4 manual M-Pesa Till/Paybill reference + Bank/Cash verification; Phase 4C.5 Daraja STK Push + authenticated, idempotent callback handler (`CheckoutRequestID` unique). | Immediate live Daraja dependency. | Unblocks farm operations now; isolates Daraja credentials (`MPESA_*` env vars) and callback verification behind `PaymentProvider`. | Decision #6 |
| 10 | **Refund Architecture** | **Separate `Refund` table** (`REQUESTED`, `APPROVED`, `PROCESSED`, `FAILED`) linked to verified `PaymentTransaction`; never overwrites original payment rows. | Negative payment rows without workflow. | Enforces `ADMIN`-only refund approval, audit trail, and exact financial reporting. | Decision #5 |
| 11 | **Collection vs Delivery** | **Explicit `fulfilmentMethod`: `FARM_COLLECTION` (KSh 0) vs `FARM_DELIVERY` (server-calculated fee from `DeliveryZone`)**. | Delivery-only or free delivery. | Supports Meru walk-in/pickup customers and zoned delivery with server-validated fees. | Decision #2, #3 |
| 12 | **Dispatch & Driver Integration** | **`Delivery` record linked 1:1 (or N:1 route) to `Order`** with `DISPATCHER` assignment, `DRIVER` execution, and required Proof of Delivery (`recipientName`, `deliveredAt`, notes). | Status string on `Order` only. | Activates existing `/orders`, `/deliveries`, and `/driver` routes cleanly. | Decision #7 |
| 13 | **Customer Order Tracking** | **`/home/orders`, `/home/orders/:id`, `/home/deliveries`** showing customer-safe `OrderStatus`, `paymentStatus`, line items, and delivery progress (no internal stock/flock data). | Email-only updates. | Uses existing customer portal navigation. | Confirm |
| 14 | **Notification Events** | **Reuse `Notification` model** on `ORDER_CONFIRMED`, `PAYMENT_VERIFIED`, `READY_FOR_DISPATCH`, `DISPATCHED`, `DELIVERED`, `CANCELLED`, `REFUNDED` + staff alerts for new orders. | Polling only. | Immediate in-app visibility for customers and staff. | Confirm |
| 15 | **Finance Integration** | **Derive revenue strictly from `VERIFIED` `PaymentTransaction` minus `PROCESSED` `Refund`** (never from `PENDING_PAYMENT` or `CANCELLED` orders). | Count order totals at submission. | Prevents treating unpaid orders as received income; ready for Phase 5 Finance module. | Confirm |
| 16 | **SQLite & PostgreSQL Concurrency** | **SQLite:** write-locked `$transaction` + `runWithLockRetry` + atomic `updateMany` (`availableUnits - reservedUnits >= qty`). **PostgreSQL:** `SELECT ... FOR UPDATE` on `Product` & `Order` rows (or `IsolationLevel.Serializable`) before updating `reservedUnits`. | Optimistic locking only. | Prevents concurrent overselling and stale balance snapshots across both DB engines. | Confirm |
| 17 | **Multi-Tenant Readiness** | Keep all new tables (`Order`, `Cart`, `PaymentTransaction`, `Delivery`) scoped by `id` + explicit foreign keys so a future `farmId`/`tenantId` column can be added cleanly. | Hardcoded single-farm globals. | Preserves SaaS migration path. | Confirm |

---

## 2. Simplified Order State Machine

| State | Meaning | Who Can Enter | Permitted Next States | Stock Reserved? | Payment Required? | Notify & Audit |
|---|---|---|---|---|---|---|
| `PENDING_PAYMENT` | Submitted, awaiting payment verification | `CUSTOMER` (checkout) | `CONFIRMED`, `EXPIRED`, `CANCELLED` | **Yes** (`ACTIVE` hold) | Pending | Customer + Admin notify; `ORDER_CREATED` |
| `CONFIRMED` | Payment verified (or approved Pickup/COD) | System (callback) / `ADMIN` / `MANAGER` | `PREPARING`, `CANCELLED` | **Yes** (`ACTIVE` hold) | Verified (or approved COD/Pickup) | Customer notify; `ORDER_CONFIRMED` |
| `PREPARING` | Farm packing items | `ADMIN`, `MANAGER`, `DISPATCHER` | `READY_FOR_DISPATCH`, `CANCELLED` | **Yes** | Yes (or COD) | `ORDER_PREPARING` |
| `READY_FOR_DISPATCH` | Packed; awaiting pickup or driver | `ADMIN`, `MANAGER`, `DISPATCHER` | `DISPATCHED`, `DELIVERED` (Farm Collection handover), `CANCELLED` | **Yes** (`ACTIVE` hold until handover) | Yes (or COD/Pickup) | Customer notify; `ORDER_READY` |
| `DISPATCHED` | Handed to `DRIVER` for delivery (goods left farm) | `ADMIN`, `MANAGER`, `DISPATCHER` | `DELIVERED`, `CANCELLED` (admin-only after return inspection) | **Consumed** (`FULFILLED` + physical `DEALLOCATE_OUT` movement at dispatch) | Yes (or COD) | Customer + Driver notify; `ORDER_DISPATCHED` |
| `DELIVERED` | POD recorded by `DRIVER` or Farm Gate handover | `DRIVER` (POD), `ADMIN`, `MANAGER` | `COMPLETED`, `REFUNDED` | **Consumed** (deducted at Farm Gate handover if Collection, or already at `DISPATCHED` if Delivery) | **Yes (must be `PAID`)** | Customer notify; `ORDER_DELIVERED` |
| `COMPLETED` | Closed, paid, fulfilled | System / `ADMIN` / `MANAGER` | `REFUNDED` (admin-only) | **Fulfilled** | **Yes (`PAID`)** | `ORDER_COMPLETED` |
| `EXPIRED` | Reservation TTL elapsed before payment | System sweep / lazy check | — (terminal) | **Released** | No | Customer notify; `ORDER_EXPIRED` |
| `CANCELLED` | Cancelled before completion | `CUSTOMER` (before `PREPARING`), `ADMIN`, `MANAGER` | `REFUNDED` (if paid) | **Released** (or restored) | No | Customer notify; `ORDER_CANCELLED` |
| `REFUNDED` | Verified payment refunded | `ADMIN` only | — (terminal) | **Released / Restored** | Refunded | Customer notify; `ORDER_REFUNDED` |

**Forbidden Transitions:**
- `DELIVERED` / `COMPLETED` cannot be entered without `PaymentStatus === 'PAID'` (even for COD/Pickup, payment must be recorded before `DELIVERED` -> `COMPLETED`) and POD (`recipientName`).
- `CUSTOMER` cannot cancel once `PREPARING` or later.
- `WORKER` cannot transition financial/payment/refund states.

---

## 3. Proposed Data Model (Additive Prisma Models)

1. **`Cart` & `CartItem`**: `userId` (`@unique`), `productId`, `quantityUnits` (`Int > 0`). Zero stock mutation.
2. **`DeliveryZone`**: `name`, `feeMinor` (`Int >= 0`), `isActive`. Configured by `ADMIN`/`MANAGER`.
3. **`Order`**: `orderNumber` (`@unique`), `customerId`, `status`, `paymentStatus`, `fulfilmentMethod` (`FARM_COLLECTION` | `FARM_DELIVERY`), `deliveryZoneId?`, `deliveryAddress?`, `deliveryPhone?`, `subtotalMinor`, `deliveryFeeMinor`, `totalMinor`, `idempotencyKey` (`@unique`), `reservationExpiresAt?`, `notes?`, `confirmedAt?`, `completedAt?`, `cancelledAt?`, `cancellationReason?`.
4. **`OrderItem`**: `orderId`, `productId`, `skuSnapshot`, `nameSnapshot`, `saleUnitLabelSnapshot`, `unitPriceMinorSnapshot`, `quantityUnits`, `lineTotalMinor` (all server-computed snapshots so later price edits never alter historical orders).
5. **`StockReservation`**: `orderId`, `productId`, `quantityUnits`, `status` (`ACTIVE` | `RELEASED` | `FULFILLED` | `EXPIRED`), `expiresAt?`, `releasedAt?`, `fulfilledAt?`. Plus `reservedUnits Int @default(0)` on `Product`.
6. **`OrderStatusHistory`**: Immutable audit trail of `(orderId, fromStatus, toStatus, actorId, reason, createdAt)`.
7. **`PaymentTransaction`**: `orderId`, `method` (`MPESA_STK` | `MPESA_MANUAL` | `BANK_TRANSFER` | `CASH`), `status` (`PENDING` | `VERIFIED` | `FAILED` | `REVERSED`), `amountMinor`, `externalRef?` (`@unique` when verified, e.g. M-Pesa Receipt `MPE...`), `checkoutRequestId?` (`@unique`), `idempotencyKey` (`@unique`), `recordedById?`, `verifiedById?`, `verifiedAt?`, `rawCallbackMeta?`.
8. **`Refund`**: `orderId`, `paymentTransactionId`, `amountMinor`, `status` (`REQUESTED` | `APPROVED` | `PROCESSED` | `FAILED`), `reason`, `requestedById`, `approvedById?`, `processedAt?`.
9. **`Delivery`**: `orderId` (`@unique`), `driverId?`, `assignedById?`, `status` (`PENDING` | `ASSIGNED` | `IN_TRANSIT` | `DELIVERED` | `FAILED`), `scheduledDate?`, `dispatchedAt?`, `deliveredAt?`, `recipientName?`, `proofNotes?`, `failureReason?`.

---

## 4. Six-Role RBAC Matrix

| Capability | `ADMIN` | `MANAGER` | `WORKER` | `DISPATCHER` | `DRIVER` | `CUSTOMER` |
|---|---|---|---|---|---|---|
| Cart & Checkout (`/api/cart`, `POST /api/orders`) | — | — | — | — | — | Own only |
| View Orders | All | All | Prep view (if enabled) | Fulfilment queue | Assigned deliveries | Own only |
| Confirm / Cancel Orders | Yes | Yes | No | No | No | Cancel own pre-prep |
| Record / Verify Manual Payment | Yes | Yes | No | No | Cash POD (if enabled) | Submit ref only |
| Approve / Process Refunds | **Yes** | No | No | No | No | Request only |
| Assign Driver & Dispatch (`/api/deliveries`) | Yes | Yes | No | **Yes** | No | Track own |
| Record Delivery / POD (`/api/driver/deliveries`) | Yes | Yes | No | No | **Assigned only** | Confirm receipt |

---

## 5. Proposed API Surface

- **Customer Cart & Orders:** `GET/PUT/DELETE /api/cart`, `POST /api/orders` (with `Idempotency-Key`), `GET /api/orders/mine`, `GET /api/orders/mine/:id`, `POST /api/orders/mine/:id/cancel`.
- **Internal Order & Payment Management:** `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/confirm`, `POST /api/orders/:id/prepare`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/payments` (manual verify), `POST /api/orders/:id/refunds` (`ADMIN` only).
- **M-Pesa (Phase 4C.5):** `POST /api/payments/mpesa/stk-push`, `POST /api/payments/mpesa/callback` (authenticated/allowlisted + idempotent on `CheckoutRequestID` + `MpesaReceiptNumber`).
- **Dispatch & Driver:** `GET /api/deliveries`, `POST /api/orders/:id/dispatch`, `GET /api/driver/deliveries`, `POST /api/driver/deliveries/:id/deliver`, `POST /api/driver/deliveries/:id/fail`.

---

## 6. Recommended Phased Implementation Sequence

1. **Phase 4C.1 — Schema, Shared Types & Validators:** Additive Prisma models (`Cart`, `Order`, `OrderItem`, `StockReservation`, `PaymentTransaction`, `Refund`, `Delivery`, `DeliveryZone`, `Product.reservedUnits`) + Zod schemas.
2. **Phase 4C.2 — Cart, Order Creation & Stock Reservation Backend (Complete):** Server-side cart, transactional checkout, `reservedUnits` reservation + expiry, cancellation/release, and concurrency tests.
3. **Phase 4C.3 — Customer Cart, Checkout & Order Tracking UI:** `/home/cart`, checkout flow, `/home/orders`, `/home/orders/:id`, `/home/deliveries`.
4. **Phase 4C.4 — Admin Order Management & Manual Payment Verification:** `/orders` workspace, `OrderStatus` transitions, manual M-Pesa/Bank/Cash payment verification, `ADMIN`-only refunds.
5. **Phase 4C.5 — Automated M-Pesa Daraja Integration:** STK Push initiation + authenticated idempotent callback verification.
6. **Phase 4C.6 — Dispatch & Driver Delivery Execution:** `/deliveries` (`DISPATCHER`) and `/driver` (`DRIVER`) with POD and completion stock deduction.
7. **Phase 4C.7 — Finance Reporting & Final Acceptance QA:** Verified revenue/refund aggregation + full 6-role E2E & concurrency audit.
