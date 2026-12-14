# Ziwani Management — Phase 3B Pre-Implementation Audit: Feed Management

**Phase:** 3B — Feed Management (Audit & Design Only)  
**Status:** Audit complete; awaiting user approval before implementation  
**Baseline:** Phases 1, 2A–2G, and 3A complete on branch `main` (commit `8115112` preserved)

---

## 1. Existing Architecture & Baseline Findings

- **Git & Workspace:** Branch `main`, baseline commit `8115112`, all Phase 2A–2G and Phase 3A work present in working tree (uncommitted per milestone policy).
- **Verification Baseline (verified at close of Phase 3A):**
  - `npm test`: **139/139 passed** (`shared` 13/13, `server` 82/82, `client` 44/44)
  - `npm run typecheck`: **0 errors** across `shared`, `server`, and `client`
  - `npm run build`: **Passed** (`vite build` succeeded)
  - Prisma: **3 migrations** applied (`20261212105428_add_houses_flocks`, `20261212220733_add_egg_production`), schema valid and up to date.
- **Database Backup:** `server/prisma/dev.db` backed up to `scratch/dev.db.pre-3b.bak` before any Phase 3B schema design.
- **Reusable Infrastructure:**
  - `House`, `Flock`, `User`, `AuditLog` models and `audit()` service (`server/src/services/audit.service.ts`).
  - `requireAuth` & `requireRole` middleware, `asyncHandler`, `HttpError` helpers, and `/api/dashboard/farm-overview` pattern.
  - Shared design system (`Panel`, `DataTable`, `Modal`, `PageHeader`, `StatusDot`, `LineChart`, `BarChart`, `TextField`, `SelectField`, `Button`).

---

## 2. Proposed Database Models & Relationships

### Canonical Storage Representation (No Floating-Point Arithmetic)
All feed quantities are stored as **exact integer grams (`Int`)**:
- `1 kg` = `1,000` grams; `2.5 kg` = `2,500` grams; `50 kg` = `50,000` grams.
- Input in `kg` (up to 3 decimal places) is converted to integer grams at the Zod/helper boundary (`shared/src/feedUnits.ts`), avoiding IEEE-754 floating-point drift in SQLite and PostgreSQL.

### Model 1: `FeedType`
| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `Int` | `@id @default(autoincrement())` |
| `code` | `String` | `@unique` (normalized uppercase, e.g. `LAY-MASH`) |
| `name` | `String` | Display name (e.g. `Layers mash`) |
| `description` | `String?` | Optional notes |
| `poultryCategory` | `String?` | `LAYER \| BROILER \| KIENYEJI \| GROWER \| GENERAL` (optional) |
| `lowStockThresholdGrams` | `Int?` | Nullable user-configured threshold; never invented |
| `currentStockGrams` | `Int` | `@default(0)` materialized balance, updated atomically in `$transaction` |
| `isActive` | `Boolean` | `@default(true)` |
| `createdById` | `Int?` | FK -> `User` (`ON DELETE RESTRICT`) |
| `createdAt` / `updatedAt` | `DateTime` | Timestamps |

### Model 2: `FeedStockMovement` (Append-Only Ledger)
| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `Int` | `@id @default(autoincrement())` |
| `feedTypeId` | `Int` | FK -> `FeedType` (`ON DELETE RESTRICT`) |
| `movementType` | `String` | `STOCK_RECEIVED \| FEED_ISSUED \| STOCK_ADJUSTMENT \| STOCK_REVERSAL` |
| `quantityDeltaGrams` | `Int` | Positive for receipts/positive adjustments; negative for issues/negative adjustments |
| `balanceBeforeGrams` | `Int` | Balance before this movement |
| `balanceAfterGrams` | `Int` | Balance after this movement (`>= 0`) |
| `movementDate` | `DateTime` | UTC midnight date of transaction |
| `flockId` | `Int?` | Required for `FEED_ISSUED`; FK -> `Flock` (`ON DELETE RESTRICT`) |
| `houseId` | `Int?` | Assigned house snapshot at issue time; FK -> `House` (`ON DELETE RESTRICT`) |
| `referenceNo` | `String?` | Optional batch, bag, or delivery slip reference |
| `idempotencyKey` | `String?` | `@unique` optional client key to prevent duplicate retries |
| `sourceRef` | `String?` | Optional external/future procurement reference (no supplier/cost entity yet) |
| `reason` | `String?` | Required for `STOCK_ADJUSTMENT` and `STOCK_REVERSAL` |
| `notes` | `String?` | Optional operational notes |
| `reversedMovementId` | `Int?` | `@unique` self-relation to reversed `FeedStockMovement` (prevents double reversal) |
| `recordedById` | `Int` | FK -> `User` (`ON DELETE RESTRICT`) |
| `createdAt` | `DateTime` | `@default(now())` |

Indexes: `@@index([feedTypeId, movementDate])`, `@@index([movementType, movementDate])`, `@@index([flockId, movementDate])`, `@@index([houseId, movementDate])`.

---

## 3. Stock Ledger & Balance Calculation Strategy

- Every stock change executes inside a single `prisma.$transaction`:
  - **Outbound (`FEED_ISSUED`, negative `STOCK_ADJUSTMENT`, or `STOCK_REVERSAL` of a receipt):** Uses an atomic conditional SQL update:
    ```ts
    const res = await tx.feedType.updateMany({
      where: { id: feedTypeId, isActive: true, currentStockGrams: { gte: decGrams } },
      data: { currentStockGrams: { decrement: decGrams } },
    });
    if (res.count === 0) throw badRequest('Insufficient feed stock.');
    ```
    This prevents negative stock even under concurrent requests.
  - **Inbound (`STOCK_RECEIVED`, positive `STOCK_ADJUSTMENT`, or `STOCK_REVERSAL` of an issue):** Validates `feedType.isActive` (for receipts) and executes `tx.feedType.update({ where: { id: feedTypeId }, data: { currentStockGrams: { increment: incGrams } } })`.
  - **Ledger Consistency:** `FeedStockMovement` is written in the same transaction using `balanceAfterGrams` and `balanceBeforeGrams = balanceAfterGrams - quantityDeltaGrams`. Any failure rolls back the balance update.
  - **Duplicate Submission Protection:** Optional `idempotencyKey` (`@unique`) converts `P2002` into `409 Conflict`.

---

## 4. Feed Consumption Workflow (`FEED_ISSUED`)

1. Validate `feedTypeId`, `flockId`, `quantityKg` (`> 0`, converted to `quantityGrams >= 1`), and `movementDate`.
2. Verify `feedType` exists and `isActive === true`.
3. Verify `flock` exists, `flock.status === 'ACTIVE'`, and `flock.house.status === 'ACTIVE'`.
4. Atomically decrement `feedType.currentStockGrams` (rejecting with `400` if insufficient stock).
5. Insert `FeedStockMovement` (`FEED_ISSUED`, `flockId`, `houseId: flock.houseId`, `quantityDeltaGrams: -quantityGrams`).
6. Write `FEED_ISSUED` audit log.

---

## 5. Stock Adjustment & Correction Strategy

- **No Deletion or Mutation:** `FeedStockMovement` records are immutable; no `PATCH` or `DELETE` endpoints exist.
- **Adjustments (`STOCK_ADJUSTMENT`):** Authorized `ADMIN` or `MANAGER` records a positive or negative `quantityDeltaGrams` (`!== 0`) with a mandatory `reason` (min 3 chars). Negative adjustments use the same `currentStockGrams >= decGrams` atomic guard.
- **Reversals (`STOCK_REVERSAL`):** Authorized `ADMIN` or `MANAGER` may reverse a specific movement once (`reversedMovementId` is `@unique`), creating a compensating movement (`-original.quantityDeltaGrams`) with a mandatory `reason`. Reversing a receipt checks that `currentStockGrams >= original.quantityDeltaGrams`.

---

## 6. API Endpoint Specifications

Mounted at `/api/feed`:
- `GET /api/feed/types` — List feed types + current stock + low-stock flag (`ADMIN`, `MANAGER`, `WORKER`).
- `POST /api/feed/types` — Create feed type (`ADMIN`, `MANAGER`).
- `PATCH /api/feed/types/:id` — Update name, description, poultry category, `lowStockThresholdKg`, `isActive` (`ADMIN`, `MANAGER`).
- `POST /api/feed/receipts` — Record `STOCK_RECEIVED` (`ADMIN`, `MANAGER`).
- `POST /api/feed/issues` — Record `FEED_ISSUED` to active flock (`ADMIN`, `MANAGER`).
- `POST /api/feed/adjustments` — Record `STOCK_ADJUSTMENT` (`ADMIN`, `MANAGER`).
- `POST /api/feed/movements/:id/reverse` — Record `STOCK_REVERSAL` (`ADMIN`, `MANAGER`).
- `GET /api/feed/movements` — Paginated ledger with filters (`feedTypeId`, `movementType`, `flockId`, `houseId`, `from`, `to`, `search`) (`ADMIN`, `MANAGER`, `WORKER`).
- `GET /api/feed/summary?days=14` — Stock balances, daily/weekly/monthly consumption, consumption by flock & house, configured low-stock alerts, recent movements (`ADMIN`, `MANAGER`, `WORKER`).

---

## 7. Request & Response Validation (`@ziwani/shared`)

- `feedUnits.ts`: `kgToGrams(kg)` (validates finite number > 0 or non-zero, max 3 decimal places, converts to integer grams), `gramsToKg(grams)`, `formatKg(grams)`.
- Zod schemas: `createFeedTypeSchema`, `updateFeedTypeSchema`, `recordFeedReceiptSchema`, `recordFeedIssueSchema`, `recordFeedAdjustmentSchema`, `reverseFeedMovementSchema`, `feedMovementListQuerySchema`, `feedSummaryQuerySchema`.

---

## 8. Role-Permission Matrix

| Capability | ADMIN | MANAGER | WORKER | DISPATCHER / DRIVER / CUSTOMER |
|---|---|---|---|---|
| View feed types, stock & summary | Yes | Yes | Read-only | 403 |
| View feed movement history | Yes | Yes | Read-only | 403 |
| Create / edit feed types & thresholds | Yes | Yes | 403 | 403 |
| Record stock receipts | Yes | Yes | 403 | 403 |
| Issue feed to active flocks | Yes | Yes | 403 | 403 |
| Record adjustments / reversals | Yes | Yes | 403 | 403 |

*Accountability note:* `WORKER` remains read-only until house-level worker assignments are implemented.

---

## 9. Frontend Page & Component Plan

- **Service:** `client/src/services/feed.ts`
- **Page:** `client/src/pages/FeedPage.tsx` (route `/feed`, replacing placeholder)
  - Summary KPIs (`Total stock (kg)`, `Consumed today (kg)`, `7-day consumption (kg)`, `Low-stock types` — using configured thresholds only).
  - Feed inventory table by type (`Code`, `Name`, `Category`, `Current stock (kg)`, `Threshold (kg)`, `Status`, actions).
  - Consumption by flock & by house + `LineChart` daily consumption trend.
  - Movement history directory (`Date`, `Type`, `Feed`, `Quantity (kg)`, `Balance after (kg)`, `Flock / House`, `Recorded by`, `Reverse` action).
- **Modals (`client/src/features/feed/`):** `FeedTypeModal.tsx`, `ReceiveFeedModal.tsx`, `IssueFeedModal.tsx`, `AdjustFeedModal.tsx`, `ReverseMovementModal.tsx`.

---

## 10. Dashboard Integration Plan

- Integrate `feedService.summary({ days: 14 })` into `TodayPage.tsx` (`AdminDashboardView` and `StaffOperationalView`):
  - Show live **Available feed stock (kg)**, **Feed consumed today (kg)**, **Low-stock feed alerts** (only when `lowStockThresholdGrams` is configured and `currentStockGrams <= lowStockThresholdGrams`), and **Recent feed issues**.
  - Update `Module status` row on `AdminDashboardView` to mark `Feed management` as `Live` while keeping Health, Procurement, Sales, and Finance as `Awaiting module`.

---

## 11. Database Migration & Backup Strategy

- Backup `server/prisma/dev.db` before migration (`scratch/dev.db.pre-3b.bak` already created; re-verify prior to `migrate dev`).
- Use `npx prisma migrate dev --name add_feed_management --create-only` to inspect SQL before applying, then `npx prisma migrate dev`.
- Never reset `dev.db`; run all automated and E2E tests against isolated `test.db` / `e2e-feed.db`.

---

## 12. Test Plan

- **Shared (`feedUnits.test.ts`):** `kgToGrams` / `gramsToKg` precision, 3-decimal boundary, rejection of `NaN`/negative/excess-precision inputs.
- **Server (`feed.test.ts`):**
  - Feed type creation, duplicate code `409`, threshold validation.
  - Stock receipt, feed issue to active flock, atomic balance updates.
  - Insufficient stock rejection (`400`), zero/negative quantities (`400`), closed flock / inactive house / inactive feed type rejection (`400`).
  - Concurrent feed issues (`Promise.all`) verifying stock never goes negative.
  - Concurrent/duplicate `idempotencyKey` (`409`).
  - Controlled adjustment + transaction rollback on simulated ledger failure.
  - Movement reversal (`STOCK_REVERSAL`) + double-reversal rejection (`409`) + ledger immutability (no `DELETE`/`PATCH`).
  - Summary metrics & low-stock alerts (only when threshold configured).
  - 6-role RBAC (`ADMIN`/`MANAGER` vs `WORKER` read-only vs `DISPATCHER`/`DRIVER`/`CUSTOMER` `403`).
- **Client & E2E:** `FeedPage.test.tsx`, `TodayPage.test.tsx`, and isolated browser E2E (`feed-verify.mts`) across `1440px`, `1024px`, `768px`, `390px`, `360px`.

---

## 13. Explicit Scope Exclusions

- No supplier purchasing, purchase orders, supplier invoices, payment processing, or feed cost/finance accounting (deferred to Phase 3E/3F).
- No invented feed prices, stock quantities, feeding targets, or default low-stock thresholds.
- No worker-house assignments (deferred to a dedicated accountability phase).

---

## 14. Ordered Implementation Stages

1. **Stage 1 — Schema & Shared:** Add `FeedType` and `FeedStockMovement` to `schema.prisma`, apply migration, add `shared/src/feedUnits.ts` + Zod schemas + types.
2. **Stage 2 — Backend:** Implement `server/src/services/feed.service.ts`, `server/src/routes/feed.routes.ts` (`/api/feed`), and `server/tests/feed.test.ts`.
3. **Stage 3 — Frontend & Dashboard:** Build `client/src/services/feed.ts`, `FeedPage.tsx`, modals, `TodayPage.tsx` integration, and `FeedPage.test.tsx`.
4. **Stage 4 — QA & Report:** Run `npm test`, `npm run typecheck`, `npm run build`, Prisma checks, isolated browser E2E across 5 viewports, and write `docs/PHASE_3B_COMPLETION_REPORT.md`.
