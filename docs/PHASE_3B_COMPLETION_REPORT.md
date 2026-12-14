# Ziwani Management — Phase 3B Completion Report

**Phase:** 3B — Feed Management  
**Status:** Complete (awaiting Phase 3C approval)  
**Baseline Commit Preserved:** `8115112` (no Phase 2/3 commits created)  
**Database Backups:** `scratch/dev.db.pre-3b.bak` and `scratch/dev.db.pre-3b-impl-20261213-0144.bak`

---

## 1. Database Schema & Migration

Migration `20261212224603_add_feed_management` applied to `server/prisma/schema.prisma`:

- **`FeedType`**: `id`, `code` (`@unique`), `name`, `description?`, `poultryCategory?`, `lowStockThresholdGrams?` (nullable user-configured threshold), `currentStockGrams` (`Int @default(0)`), `isActive`, `createdById`, `createdAt`, `updatedAt`.
- **`FeedStockMovement`**: `id`, `feedTypeId`, `movementType`, `quantityDeltaGrams` (`Int`), `balanceBeforeGrams`, `balanceAfterGrams`, `movementDate`, `flockId?`, `houseId?`, `referenceNo?`, `idempotencyKey?` (`@unique`), `sourceRef?`, `reason?`, `notes?`, `reversedMovementId?` (`@unique` self-relation), `recordedById`, `createdAt`.
- **Canonical Storage & Sign Convention:** All feed quantities are stored as exact integer grams (`1 kg = 1,000 g`). `STOCK_RECEIVED` is positive (`+`), `FEED_ISSUED` is negative (`-`), `STOCK_ADJUSTMENT` is positive or negative (`+/-`), and `STOCK_REVERSAL` is `-original.quantityDeltaGrams`.

---

## 2. Stock Ledger, Idempotency & Concurrency Safeguards

- **Atomic Conditional Outbound Updates (`server/src/services/feed.service.ts`):** `FEED_ISSUED`, negative `STOCK_ADJUSTMENT`, and receipt reversals execute `tx.feedType.updateMany({ where: { id, isActive: true, currentStockGrams: { gte: dec } }, data: { currentStockGrams: { decrement: dec } } })` inside `prisma.$transaction`, preventing negative stock under concurrent requests.
- **Lock Retry:** `runWithLockRetry` retries transient SQLite lock/serialization errors (`P2034`, `SQLITE_BUSY`) up to 4 times with backoff.
- **Mandatory Idempotency:** All receipts, issues, adjustments, and reversals require `idempotencyKey` (`@unique` in DB). Duplicate sequential or concurrent submissions return `{ movement, deduplicated: true }` without mutating stock twice.
- **Immutability & Reversal Rules:** No `PATCH` or `DELETE` endpoints exist for `FeedStockMovement`. Reversals create a new `STOCK_REVERSAL` movement (`reversedMovementId` `@unique` prevents double reversal), cannot reverse an existing `STOCK_REVERSAL`, and allow reversing historical movements on deactivated feed types while ordinary receipts/issues on inactive feed types are rejected (`400`).
- **Reconciliation:** `reconcileFeedBalances()` compares `FeedType.currentStockGrams` against `SUM(FeedStockMovement.quantityDeltaGrams)` without silently repairing mismatches.

---

## 3. API Endpoints & Permission Matrix

Mounted at `/api/feed`:

| Endpoint | ADMIN | MANAGER | WORKER | DISPATCHER / DRIVER / CUSTOMER |
|---|---|---|---|---|
| `GET /api/feed/types`, `/types/:id` | 200 | 200 | 200 | 403 |
| `POST /api/feed/types`, `PATCH /types/:id` | 201 / 200 | 201 / 200 | 403 | 403 |
| `POST /api/feed/receipts` | 201 (200 dup) | 201 (200 dup) | 403 | 403 |
| `POST /api/feed/issues` | 201 (200 dup) | 201 (200 dup) | 403 | 403 |
| `POST /api/feed/adjustments` | 201 (200 dup) | 201 (200 dup) | 403 | 403 |
| `POST /api/feed/movements/:id/reverse` | 201 (200 dup) | 201 (200 dup) | 403 | 403 |
| `GET /api/feed/movements` | 200 | 200 | 200 | 403 |
| `GET /api/feed/summary` | 200 | 200 | 200 | 403 |

---

## 4. Frontend & Dashboard Integration

- **Service & Labels:** `client/src/services/feed.ts`, `client/src/features/feed/feedLabels.ts`.
- **Pages & Modals:** `client/src/pages/FeedPage.tsx` (`/feed`), `FeedTypeModal.tsx`, `ReceiveFeedModal.tsx`, `IssueFeedModal.tsx`, `AdjustFeedModal.tsx`, `ReverseMovementModal.tsx`, and `/feed` routing in `client/src/app/App.tsx`.
- **Today Dashboard:** `TodayPage.tsx` and `FarmOperationalSection.tsx` display live `Feed stock & consumption` (`Available stock`, `Consumed today`, `Low-stock alerts`), `Recent feed movements`, and `Feed management: Live` in `Module status`.

---

## 5. Verification Results

- **`npm test`:** **147/147 passed** (exit code `0`)
  - `@ziwani/shared`: 4 files, **14/14 passed** (`feedUnits.test.ts` 1/1)
  - `@ziwani/server`: 9 files, **86/86 passed** (`feed.test.ts` 4/4 including concurrency, idempotency, reversals, rollback, reconciliation, flock/house guards, and 6-role RBAC)
  - `@ziwani/client`: 11 files, **47/47 passed** (`FeedPage.test.tsx` 3/3, `TodayPage.test.tsx` 3/3)
- **`npm run typecheck`:** **0 errors** across `shared`, `server`, and `client` (exit code `0`).
- **`npm run build`:** **Passed** (`vite build` succeeded, exit code `0`).
- **Prisma (`npx prisma validate`, `npx prisma migrate status`):** Schema valid; 4 migrations found, database up to date (exit code `0`).
- **Browser E2E (`feed-verify.mts` on isolated `e2e-feed.db`):** **10/10 checks passed** (exit code `0`), covering feed type create/edit with 50 kg threshold, 100 kg receipt, 60 kg issue to `FLK-3B-01` + low-stock alert (`40 kg <= 50 kg`), `+20 kg` adjustment + `-20 kg` reversal, `Today` dashboard live feed metrics, zero horizontal overflow across `1440px`, `1024px`, `768px`, `390px`, `360px`, `WORKER` read-only/`403`, and `CUSTOMER` redirect/`403`.
- **Screenshots (`docs/qa/phase-3b/`):** `feed-page-1440.png`, `today-with-feed-1440.png`, `feed-mobile-390.png`, `feed-mobile-360.png`.

---

## 6. Known Limitations & Next Phase

- Supplier purchasing, purchase orders, supplier invoices, and feed pricing/finance remain out of scope until **Phase 3E/3F**.
- `WORKER` remains read-only until house-level worker assignments are implemented.
- Next recommended phase: **Phase 3C (Poultry health, vaccination and medication)**.
