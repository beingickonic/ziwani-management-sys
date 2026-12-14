# Phase 4B.2 Completion Report — Product Catalogue Backend & Transactional Stock Ledger

**Date:** 2026-12-14  
**Stage:** Phase 4B.2 — Product Catalogue Backend, Transactional Stock Ledger & RBAC APIs  
**Status:** Complete (awaiting independent review before Phase 4B.3)  
**Baseline Git Tag:** `v1.0.0-dev` (preserved; no commits or tags created)  
**Frontend Changes:** None (`client/` untouched)

---

## 1. Summary of Implemented Scope

Phase 4B.2 delivers the backend service layer, REST APIs, transactional stock ledger, egg collection traceability, withdrawal-restriction guards, and 6-role RBAC enforcement for the Ziwani Product Catalogue.

### Shared Types & Validation (`shared/`)
- **`shared/src/types.ts`**: Added `ProductStockSummary`, `ProductReconciliationMismatch`, and `ProductReconciliationReport` interfaces.
- **`shared/src/validators.ts`**: Added `productMovementListQuerySchema` for paginated ledger movement queries (`productId`, `movementType`, `dateFrom`, `dateTo`, `page`, `pageSize`).

### Product Service & Transactional Stock Ledger (`server/src/services/product.service.ts`)
- **Product Management (`createProduct`, `listProducts`, `getProductById`, `updateProduct`)**:
  - Supports `EGG_TRAY`, `EGG_CRATE`, `LIVE_BIRD`, `DRESSED_CHICKEN`, and `OTHER` categories.
  - Enforces unique SKU (`409` on conflict), integer minor-unit pricing (`unitPriceCents`), optional `EggPackaging` linkage, optional curated `https://` image URLs, and safe `imageUrl` / `isActive` updates.
  - Rejects `eggPackagingId` on non-egg categories and requires `eggPackagingId` for `EGG_TRAY` / `EGG_CRATE` products.
- **Customer-Safe Catalogue (`listCatalogue`, `getCatalogueItemById`)**:
  - Returns only `isActive: true` products.
  - Maps stock into qualitative `availabilityStatus` (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`) without exposing exact `stockQuantity`, `lowStockThreshold`, or internal egg/flock source links to customers.
- **Transactional Stock Ledger (`allocateProductStock`, `adjustProductStock`, `reverseProductMovement`, `listProductMovements`, `getProductStockSummary`)**:
  - Executes stock mutations inside `prisma.$transaction` with `runWithLockRetry` and atomic `updateMany` balance guards (`stockQuantity >= quantity` for deductions, integer bounds validation for additions).
  - Enforces `Idempotency-Key` / `idempotencyKey` replay (`200 OK` on identical payload) and `409 Conflict` (`IDEMPOTENCY_KEY_REUSED`) on payload mismatch.
  - Supports immutable `REVERSAL` movements (`reversesMovementId` uniqueness, blocks reversing reversals, verifies balance sufficiency before reversing positive additions, and updates `EggCollectionAllocation` when reversing egg-linked allocations).
  - Records `safeAudit` entries for product lifecycle and stock ledger events without rolling back committed stock transactions on audit failure.
- **Egg Collection Traceability & Withdrawal Guards**:
  - `allocateProductStock` for egg products validates `eggCollectionId`, computes `piecesPerUnit` from linked `EggPackaging`, verifies `normalEggs + smallEggs` eligible production minus prior `EggCollectionAllocation` rows, and blocks concurrent multi-product over-allocation inside the transaction.
  - Rejects egg allocation when an active `EGG` withdrawal restriction exists on the collection's flock (`409`), and rejects poultry (`LIVE_BIRD` / `DRESSED_CHICKEN`) allocation when an active `MEAT` withdrawal restriction exists on the linked flock (`409`).
- **Read-Only Ledger Reconciliation (`reconcileProductBalances`)**:
  - Compares each product's `stockQuantity` against the net sum of its `ProductAllocationMovement` rows and compares `EggCollectionAllocation` totals against eligible `normalEggs + smallEggs`, reporting `mismatches` without mutating any data.

### API Routes (`server/src/routes/products.routes.ts`, `server/src/routes/index.ts`)
- Mounted `productsRouter` at `/api/products`:
  - `GET /api/products` (`ADMIN`, `MANAGER`, `WORKER` read-only)
  - `GET /api/products/summary` (`ADMIN`, `MANAGER`, `WORKER` read-only)
  - `POST /api/products/reconcile` (`ADMIN` only)
  - `GET /api/products/:id` (`ADMIN`, `MANAGER`, `WORKER` read-only)
  - `GET /api/products/:id/movements` (`ADMIN`, `MANAGER`, `WORKER` read-only)
  - `POST /api/products` (`ADMIN`, `MANAGER`)
  - `PATCH /api/products/:id` (`ADMIN`, `MANAGER`)
  - `POST /api/products/:id/allocations` (`ADMIN`, `MANAGER`)
  - `POST /api/products/:id/adjustments` (`ADMIN`, `MANAGER`)
  - `POST /api/products/movements/:id/reverse` (`ADMIN`, `MANAGER`)
- Mounted `catalogueRouter` at `/api/catalogue`:
  - `GET /api/catalogue` (`CUSTOMER`, `ADMIN`, `MANAGER`)
  - `GET /api/catalogue/:id` (`CUSTOMER`, `ADMIN`, `MANAGER`)
- **Role Matrix:**
  - `ADMIN`: Full authorized product operations and reconciliation (`POST /api/products/reconcile`).
  - `MANAGER`: Authorized product and operational stock operations (`403` on reconcile).
  - `WORKER`: Read-only internal product access (`GET /api/products*`, `403` on mutations and `/api/catalogue*`).
  - `CUSTOMER`: Active, visible public catalogue only (`GET /api/catalogue*`, `403` on `/api/products*`).
  - `DISPATCHER` and `DRIVER`: `403` on both `/api/products*` and `/api/catalogue*`.

### Automated Tests (`server/tests/products.test.ts`)
- 4 integration test suites covering:
  1. Product CRUD, SKU uniqueness, packaging/category constraints, HTTPS image validation, and price minor-unit enforcement.
  2. Atomic concurrent deallocations, `Idempotency-Key` replay (`200`) and mismatch (`409`), immutable reversals, transaction rollback on ledger write failure, and read-only reconciliation mismatch detection.
  3. Egg collection traceability (`normalEggs + smallEggs`), packaging conversion, concurrent multi-product egg allocation cap, and active `EGG`/`MEAT` withdrawal restriction blocks.
  4. 6-role RBAC enforcement across `/api/products` and `/api/catalogue` and customer catalogue privacy (no exact stock counts or internal source IDs).

---

## 2. Verification Results

| Check | Command | Result |
|---|---|---|
| Prisma validation & status | `cd server; npx prisma validate; npx prisma migrate status` | Exit `0`; 10 migrations up to date |
| TypeScript check | `npm run typecheck` (`shared`, `server`, `client`) | Exit `0`; 0 errors |
| Production build | `npm run build` (`client`) | Exit `0` |
| Shared tests | `npm test` (`@ziwani/shared`) | 6 files, 20/20 tests passed |
| Server tests | `npm test` (`@ziwani/server`) | 19 files, 122/122 tests passed (incl. `products.test.ts`: 4/4) |
| Client tests | `npm test` (`@ziwani/client`) | 13 files, 56/56 tests passed |
| Total automated tests | `npm test` | **198/198 passed** (38 files) |
| Development DB preservation | Read-only check vs `scratch/dev.db.pre-4b2-20261214-125311.bak` | `TABLES_CHECKED=27 DIFFS=0` |

**Backup Created:** `scratch/dev.db.pre-4b2-20261214-125311.bak` (`528,384` bytes, SHA-256: `CB05CE5D1CFAB1798D65DD21D80B40EBF5C008058D2A928C1B15BB44978A6E1D`).

---

## 3. PostgreSQL Deployment Note

Concurrent `EggCollection` allocation safety relies on SQLite's write-locked `$transaction` + `runWithLockRetry` in development. When migrating to PostgreSQL (`READ COMMITTED` default), multi-product concurrent allocations against the same `EggCollection` row must use `IsolationLevel.Serializable` or explicit row-level locking (`SELECT ... FOR UPDATE` on `EggCollection`) to preserve the same concurrency guarantee.
