# Phase 4C Discovery — Existing System Audit & Gaps (Customer Ordering & Fulfilment)

**Date:** 2026-12-14  
**Scope:** Strictly read-only discovery audit of existing capabilities, models, routes, UI placeholders, and gaps for Phase 4C (Customer Ordering, Stock Reservation, Payments, Dispatch & Delivery).  
**Baseline:** Branch `main`, tag `v1.0.0-dev` intact; zero code, schema, migration, or database changes.

---

## 1. Reusable Existing Capabilities

| Capability | Existing Implementation | Reuse Strategy for Phase 4C |
|---|---|---|
| **Authentication, Sessions & CSRF** | `server/src/routes/auth.routes.ts`, `server/src/middleware/auth.ts`, `client/src/lib/api.ts` | Reuse `httpOnly` JWT cookie (`ziwani_session`), `tokenVersion` revocation, `X-CSRF-Token`, and `requireAuth` / `requireRole`. |
| **6-Role RBAC & Customer Approval** | `shared/src/constants.ts` (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`), `User.status` (`ACTIVE` required) | Reuse `requireRole`; `CUSTOMER` already has `phone` and `address` fields on `User` (`schema.prisma:18-19`). |
| **Product Catalogue & Stock Ledger** | `Product`, `ProductAllocationMovement`, `EggCollectionAllocation` (`schema.prisma:704-781`), `product.service.ts` | Reuse `Product.availableUnits` (and `unitPriceMinor`, `saleUnitLabel`, `isActive`, `isCustomerVisible`) as the **sole** retail inventory source. Orders never draw directly from `EggCollection` or `Flock`. |
| **Withdrawal & Traceability Guards** | `assertFlockNotRestrictedInTx`, `EggCollectionAllocation`, `EggPackagingUnit` | Already enforced when allocating farm production into `Product.availableUnits`; Phase 4C orders consume already-allocated `Product` units. |
| **Money & Formatting** | `shared/src/money.ts` (`formatKsh`, `shillingsToMinor`), `CURRENCY_CODE='KES'` | Reuse integer minor units (`Int`) for all order totals, delivery fees, payments, and refunds. |
| **Customer Portal & Catalogue UI** | `HomePage.tsx`, `CustomerCataloguePage.tsx` (`/home/products`), `CustomerProductDetailPage.tsx` (`/home/products/:id`), `navigation.ts` | Reuse customer shell, `CatalogueImage`, and `/home/products` entry points; extend `CustomerOrdersPage` (`/home/orders`) and `CustomerDeliveriesPage` (`/home/deliveries`). |
| **Audit Logging & Notifications** | `server/src/services/audit.service.ts`, `Notification` model (`schema.prisma:103`), `notifications.service.ts` | Reuse `audit()` / `safeAudit()` for all order/payment/dispatch events and `prisma.notification.create` for customer & staff alerts. |

---

## 2. Missing Capabilities & Gaps

1. **No Cart or Order Models:** `server/prisma/schema.prisma` (26 models) has no `Cart`, `CartItem`, `Order`, `OrderItem`, `StockReservation`, `OrderStatusHistory`, `Payment`, `Refund`, or `Delivery` models.
2. **No Order / Dispatch / Driver / Finance Backend Routes:** `server/src/routes/index.ts` has no `/orders`, `/cart`, `/payments`, `/deliveries`, `/driver`, or `/finance` routers.
3. **Frontend Placeholders Only for Orders, Dispatch, Driver & Finance:**
   - `client/src/pages/HomePage.tsx`: `CustomerOrdersPage` (`/home/orders`) and `CustomerDeliveriesPage` (`/home/deliveries`) render honest "not enabled yet" placeholders.
   - `client/src/app/App.tsx:51-58`: `/finance`, `/orders`, `/deliveries` render `PlaceholderPage`.
   - `client/src/pages/DriverPage.tsx`: `/driver` renders `EmptyState("Driver home", "This module is not built yet.")`.
4. **No Payment / M-Pesa Configuration:** `server/src/config/index.ts` contains no M-Pesa Daraja consumer key/secret, shortcode, passkey, or callback secret. Live payment integration must be decoupled behind a provider/manual abstraction.
5. **Stock Reservation Gap:** `Product` currently has only `availableUnits` and `ProductAllocationMovement` (`ALLOCATE_IN`, `DEALLOCATE_OUT`, `ADJUSTMENT`, `REVERSAL`). Ordering requires distinguishing **available (unreserved)** vs **reserved** vs **fulfilled (deducted)** stock so unpaid/pending orders cannot oversell and cancelled/expired orders cleanly restore availability.
6. **PostgreSQL `READ COMMITTED` Concurrency Gap (Carried Forward):** Multi-row transactions on PostgreSQL require explicit `SELECT ... FOR UPDATE` row locks on `Product` (and `Order` / `StockReservation`) or `IsolationLevel.Serializable`.
