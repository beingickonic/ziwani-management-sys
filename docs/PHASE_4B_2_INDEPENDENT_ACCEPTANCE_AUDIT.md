# Phase 4B.2 Independent Acceptance Audit — Product Catalogue Backend & Transactional Stock Ledger

**Audit Date:** 2026-12-14  
**Scope:** Read-only independent audit of Phase 4B.2 (`server/src/services/product.service.ts`, `server/src/routes/products.routes.ts`, `server/src/routes/index.ts`, `server/prisma/schema.prisma`, `shared/src/validators.ts`, `server/tests/products.test.ts`, and `docs/PHASE_4B_PRODUCT_CATALOGUE_AUDIT.md`).  
**Constraints Observed:** Zero edits to application code, schemas, migrations, tests, or `server/prisma/dev.db`; no commits or tags created; `v1.0.0-dev` preserved; isolated temporary database (`scratch/audit-4b2.db`) used for supplemental concurrency/integrity tests.

---

## 1. Critical Stock-Integrity & Security Audit

| Area | Verdict | Source References | Evidence & Remaining Limitations |
|---|---|---|---|
| **A. Product Balance Integrity** | **PASS** | `product.service.ts:209,265-309,640-689`; `products.routes.ts:92-101`; `schema.prisma:754,775` | `createProduct` initializes `availableUnits: 0`. `updateProduct` uses an explicit allowlist excluding `availableUnits`, `category`, `eggPackagingUnitId`, and `baseUnitsPerSaleUnit`. `DELETE` is not exposed, and `onDelete: Restrict` protects movements and egg allocations. Every stock mutation runs inside `prisma.$transaction`, updates `Product.availableUnits` atomically via `updateMany` (`gte: dec` / `lte: MAX_SAFE_PRODUCT_UNITS - delta`), and records `balanceBeforeUnits` and `balanceAfterUnits = balanceBefore + delta`. |
| **B. Idempotency** | **PASS** *(minor edge case)* | `product.service.ts:429-472,505-512,700-712,716-725,781-792` | Concurrent same-key requests (5 simultaneous calls in isolated test) yielded `1x 201` and `4x 200 (deduplicated: true)` with `P2002` catch-and-replay returning the original movement. Different core payloads return `409 IDEMPOTENCY_KEY_REUSED`. Post-commit `safeAudit` catches errors so audit logging failures do not falsely fail or roll back committed stock movements. **Minor limitation:** `assertMovementIdempotencyMatches` (`product.service.ts:455`) checks `if (expected.eggAllocations && expected.eggAllocations.length > 0)`, so replaying an `ALLOCATE_IN` on an `EGGS` product with the same key/product/qty/date while omitting `eggCollectionAllocations` returns `200` (observed in isolated Test 4b) instead of `409`. |
| **C. Concurrency (SQLite)** | **PASS** *(PostgreSQL limitation noted)* | `product.service.ts:503-698`; `medication.service.ts:60-74` | Concurrent deallocations (`70 + 70` vs `100` in `products.test.ts:140-157`) and concurrent reversals (`1x 201, 1x 409` in isolated Test 5) pass with zero negative balances or lost updates under SQLite write-locked `$transaction` + `runWithLockRetry`. **PostgreSQL limitation:** Under PostgreSQL `READ COMMITTED`, `tx.product.findUnique` (`line 514`) reads `availableUnits` before the row lock on `updateMany`, so concurrent transactions could record stale `balanceBeforeUnits`/`balanceAfterUnits` even when `updateMany` succeeds; explicit `SELECT ... FOR UPDATE` or `IsolationLevel.Serializable` is required before PostgreSQL deployment. |
| **D. Egg Collection Traceability** | **PASS** *(PostgreSQL limitation noted)* | `product.service.ts:533-638,794-831`; `schema.prisma:766-781` | Only `normalEggs + smallEggs` are eligible (`crackedEggs`/`damagedEggs` excluded). Packaging conversion uses `baseUnitsPerSaleUnit` synced from `EggPackagingUnit.eggsPerUnit`. Concurrent single-collection (`4x 60` eggs vs `120` -> `2x 201, 2x 409`) and concurrent multi-product (`pTray` + `pPack` vs `120` -> `2x 201, 2x 409`, `120/120` allocated) passed in isolated Tests 1 & 2. Reversing `ALLOCATE_IN` after partial consumption (`409`) and concurrent double reversal (`201/409`) passed in Test 5. **PostgreSQL limitation:** `EggCollectionAllocation` capacity is enforced via application-level `aggregate` inside `$transaction` without a DB-level trigger or row lock on `EggCollection`; PostgreSQL `READ COMMITTED` requires `SELECT ... FOR UPDATE` on `EggCollection` (or `Serializable` isolation) to prevent concurrent multi-product over-allocation. |
| **E. Withdrawal Restrictions** | **PASS** | `product.service.ts:151-180,526-528,568`; `shared/src/healthUnits.ts:85-91` | `assertFlockNotRestrictedInTx` executes inside `$transaction` for both `EGG` (on egg collection's flock) and `MEAT` (on `POULTRY` product `sourceFlockId` when `delta > 0`). Only `status: 'ACTIVE'` rows block (inclusive end date); `CLEARED` and `SUPERSEDED` restrictions do not block (verified in `products.test.ts:342-377` and isolated Test 6). |
| **F. Reconciliation** | **PASS** | `product.service.ts:833-924`; `products.routes.ts:45-51` | `POST /api/products/reconcile` (`ADMIN` only) is strictly read-only, compares `Product.availableUnits` vs `SUM(ProductAllocationMovement.quantityDeltaUnits)` and `EggCollectionAllocation` totals vs `normalEggs + smallEggs`, reports discrepancies, and never silently repairs data (verified in `products.test.ts:204-218` and isolated Test 7). |
| **G. Authorization & Privacy** | **PASS** *(completion report doc mismatch)* | `products.routes.ts:37-155`; `docs/PHASE_4B_PRODUCT_CATALOGUE_AUDIT.md:79-89` | `ADMIN`: full access including `POST /api/products/reconcile`. `MANAGER`: operational CRUD/stock access, `403` on reconcile. `WORKER`: read-only access on `GET /api/products`, `/summary`, `/:id`, `/:id/movements`, `403` on mutations and `/api/catalogue` (matches `PHASE_4B_PRODUCT_CATALOGUE_AUDIT.md`). `CUSTOMER`: active+visible `/api/catalogue` only with qualitative `availabilityStatus` and zero `availableUnits`/`eggAllocations` exposure; `403` on `/api/products`. `DISPATCHER` & `DRIVER`: `403` on both. Unauthenticated: `401`. **Doc note:** `docs/PHASE_4B_2_COMPLETION_REPORT.md` inaccurately listed `GET /api/products/reconciliation` (`ADMIN`, `MANAGER`) and omitted `WORKER` read-only access, whereas the actual code in `products.routes.ts` is correct. |

---

## 2. Isolated Concurrency & Integrity Tests (`scratch/audit-4b2.ts` on `scratch/audit-4b2.db`)

Executed against a clean migrated SQLite database (`10` migrations applied, exit code `0`):
- **TEST 1 PASS:** Concurrent single-collection allocation (`4x 60` eggs vs `120` eligible) -> `2x 201`, `2x 409`.
- **TEST 2 PASS:** Concurrent multi-product allocation (`pTray` + `pPack` vs `120` eligible) -> `2x 201`, `2x 409`, `120/120` net allocated.
- **TEST 3 PASS:** Same-key concurrent idempotency (`5` simultaneous requests) -> `1x 201`, `4x 200 (deduplicated: true)`, balance `10`.
- **TEST 4 PASS:** Different-payload key reuse returns `409` (and documented `NOTE Test 4b`: omitting `eggCollectionAllocations` on replay returns `200`).
- **TEST 5 PASS:** Reversal after subsequent stock consumption returns `409`; concurrent double reversal returns `1x 201`, `1x 409`.
- **TEST 6 PASS:** Active `MEAT` withdrawal blocks `POULTRY` allocation (`409`); `CLEARED` allows (`201`).
- **TEST 7 PASS:** Reconciliation detects source-level egg collection mismatch without mutating data.
- **TEST 8 PASS:** 6-role RBAC (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`) and customer catalogue privacy verified.

---

## 3. Development Database Preservation

- **Backup:** `C:\Users\Administrator\Documents\ziwani management sys\scratch\dev.db.pre-4b2-20261214-125311.bak`
- **Size:** `528,384` bytes
- **SHA-256:** `CB05CE5D1CFAB1798D65DD21D80B40EBF5C008058D2A928C1B15BB44978A6E1D`
- **Read-Only Comparison vs `server/prisma/dev.db`:** `TABLES_CHECKED=27 DIFFS=0` (zero differences across all 27 tables).

---

## 4. Final Verification Summary

| Check | Command | Exit Code / Result |
|---|---|---|
| Prisma validation | `cd server; npx prisma validate` | Exit `0` — schema is valid |
| Prisma migration status | `cd server; npx prisma migrate status` | Exit `0` — 10 migrations found, database schema is up to date |
| TypeScript typecheck | `npm run typecheck` (`shared`, `server`, `client`) | Exit `0` — 0 errors |
| Production build | `npm run build` (`client`) | Exit `0` |
| Full automated test suite | `npm test` | Exit `0` — **198/198 passed** across 38 files (`shared`: 20/20, `server`: 122/122 incl. `products.test.ts` 4/4, `client`: 56/56) |
| Isolated audit test suite | `npx tsx ../scratch/audit-4b2.ts` (`scratch/audit-4b2.db`) | Exit `0` — 8/8 audit test groups passed |

---

## 5. Recommendation

**ACCEPT WITH LIMITATIONS** — Phase 4B.2 meets the acceptance criteria on the current SQLite development stack with three non-critical limitations explicitly documented:
1. **PostgreSQL `READ COMMITTED` Concurrency:** Before deploying to PostgreSQL, `applyProductMovement` must lock the target `Product` row and any referenced `EggCollection` rows (`SELECT ... FOR UPDATE`) or run under `IsolationLevel.Serializable` so concurrent transactions cannot observe stale balances or over-allocate an `EggCollection`.
2. **Idempotency Empty `eggAllocations` Check:** `assertMovementIdempotencyMatches` (`server/src/services/product.service.ts:455`) should compare `existing.eggAllocations` against `expected.eggAllocations ?? []` even when the replay omits `eggCollectionAllocations` on an `EGGS` `ALLOCATE_IN` movement.
3. **Completion Report Accuracy:** `docs/PHASE_4B_2_COMPLETION_REPORT.md` should be noted as having listed `GET /api/products/reconciliation` instead of `POST /api/products/reconcile` (`ADMIN` only) and omitted `WORKER` read-only `GET /api/products*` access (both are correctly implemented in `server/src/routes/products.routes.ts`).
