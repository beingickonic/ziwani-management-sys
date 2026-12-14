# Phase 4B.2 Targeted Remediation Report

**Date:** 2026-12-14  
**Scope:** Targeted remediation of findings from `docs/PHASE_4B_2_INDEPENDENT_ACCEPTANCE_AUDIT.md`.  
**Baseline:** `v1.0.0-dev` preserved; no commits or tags created; `client/` untouched; Phase 4B.3 not started.

---

## 1. Remediated Findings

### 1.1 Canonical `eggAllocations` Idempotency Comparison
- **File Changed:** `server/src/services/product.service.ts` (`assertMovementIdempotencyMatches`, lines 455–477)
- **Fix:** Removed the `expected.eggAllocations.length > 0` guard that skipped `eggAllocations` comparison when the replay payload had an empty array. Both `existing.eggAllocations` and `expected.eggAllocations ?? []` are now canonically normalized via `normalizeEggAllocations` (sorting by `eggCollectionId` ascending, merging duplicate collection IDs, and normalizing quantity sign via `Math.abs`) and compared unconditionally alongside `productId`, `movementType`, `quantityDeltaUnits`, `movementDate`, `sourceFlockId`, and `reversedMovementId`.
- **Result:**
  - Original movement with egg allocations + replay with empty allocations -> `409 IDEMPOTENCY_KEY_REUSED`.
  - Original movement without egg allocations + replay with non-empty allocations -> `409 IDEMPOTENCY_KEY_REUSED`.
  - Same allocation set in different order -> `200 OK (deduplicated: true)` returning the original movement.
  - Changed collection quantity or collection ID -> `409 IDEMPOTENCY_KEY_REUSED`.
  - Concurrent same-key requests with identical payloads -> `1x 201`, `2x 200`, 1 movement created.
  - Concurrent same-key requests with different allocation payloads -> `1x 201`, `1x 409`, 1 movement created.

### 1.2 Focused Idempotency Regression Tests
- **File Changed:** `server/tests/products.test.ts` (added 5th integration test: `enforces canonical eggAllocation idempotency comparison across empty, reordered, changed, and concurrent payloads`)
- **Coverage:** Verifies HTTP status codes, `IDEMPOTENCY_KEY_REUSED` error code, movement counts (`ProductAllocationMovement`), source allocation sums (`EggCollectionAllocation`), and final `Product.availableUnits` balances across all scenarios above.

### 1.3 Documentation Corrections
- **Files Changed:**
  - `docs/PHASE_4B_2_COMPLETION_REPORT.md`: Corrected reconciliation endpoint from `GET /api/products/reconciliation` to `POST /api/products/reconcile` (`ADMIN` only), and documented the actual 6-role matrix including `WORKER` read-only access on `GET /api/products*` and `403` for `DISPATCHER` / `DRIVER`.
  - `DEVELOPMENT_STATUS.md`: Updated Phase 4B.2 summary to reflect the canonical idempotency remediation, actual role matrix, and retained PostgreSQL `READ COMMITTED` deployment limitation.

---

## 2. Verification Results

| Check | Command | Exit Code / Result |
|---|---|---|
| Prisma validation | `cd server; npx prisma validate` | Exit `0` — schema is valid |
| Prisma migration status | `cd server; npx prisma migrate status` | Exit `0` — 10 migrations found, database schema is up to date |
| TypeScript typecheck | `npm run typecheck` (`shared`, `server`, `client`) | Exit `0` — 0 errors |
| Production build | `npm run build` (`client`) | Exit `0` |
| Full automated test suite | `npm test` | Exit `0` — **199/199 passed** across 38 files (`shared`: 20/20 in 6 files; `server`: 123/123 in 19 files including `products.test.ts` 5/5; `client`: 56/56 in 13 files) |
| Development DB preservation | Read-only check vs `scratch/dev.db.pre-4b2-remediation-20261214.bak` | `TABLES_CHECKED=27 DIFFS=0` |

**Pre-Remediation Backup:** `scratch/dev.db.pre-4b2-remediation-20261214.bak` (`528,384` bytes, SHA-256: `CB05CE5D1CFAB1798D65DD21D80B40EBF5C008058D2A928C1B15BB44978A6E1D`).

---

## 3. Remaining Limitations (Retained)

- **PostgreSQL `READ COMMITTED` Concurrency:** Before deploying Ziwani to PostgreSQL, `applyProductMovement` must acquire explicit row-level locks (`SELECT ... FOR UPDATE`) on the target `Product` row and any referenced `EggCollection` rows, or execute under `IsolationLevel.Serializable`, to prevent stale `balanceBeforeUnits`/`balanceAfterUnits` snapshots and concurrent multi-product over-allocation of an `EggCollection`.
