# Phase 3C.4 — Final Independent Stock-Integrity Audit

**Audit Type:** Read-only independent technical audit (no application code, schema, migrations, tests, or `dev.db` records modified)  
**Date:** 2026-12-13  
**Final Recommendation:** **ACCEPT** (all core stock-integrity, concurrency, idempotency, reconciliation, and RBAC guarantees pass; non-blocking limitations documented below)  

---

## Summary Matrix (Audits 1–10)

| Audit | Scope | Classification |
|---|---|---|
| Audit 1 | Stock Receipts | **PASS WITH LIMITATIONS** |
| Audit 2 | Stock Issues | **PASS** |
| Audit 3 | Adjustments | **PASS WITH LIMITATIONS** |
| Audit 4 | Reversals | **PASS WITH LIMITATIONS** |
| Audit 5 | Unit Consistency | **PASS WITH LIMITATIONS** |
| Audit 6 | Reconciliation | **PASS** |
| Audit 7 | Expiry & Low Stock | **PASS WITH LIMITATIONS** |
| Audit 8 | RBAC & Audit Logging | **PASS** |
| Audit 9 | Frontend Completeness | **PASS WITH LIMITATIONS** |
| Audit 10 | Final Regression Check | **PASS** |

---

## Audit 1 — Stock Receipts — **PASS WITH LIMITATIONS**
- **Inspected:** `server/src/services/medication.service.ts` (`receiveMedicationStock`, lines 398–515); `server/tests/medications.test.ts` (`manages medication catalogue, unit safety, expiry guards, and inactive protection`; `passes Scenarios A & B (concurrent issues), Scenario C (idempotency), Scenario D (reversal), and Scenario E (reconciliation)`).
- **Verified:**
  - Runs inside `runWithLockRetry(() => prisma.$transaction(...))`.
  - Rejects missing (`404`) and inactive (`400`) medications, and expired receipts (`expiryDate < movementDate`).
  - Atomically creates or increments `MedicationBatch`, increments `Medication.currentStockUnits`, and records `MedicationStockMovement` (`STOCK_RECEIVED`) with exact `balanceBeforeUnits` and `balanceAfterUnits`.
  - Enforces `idempotencyKey @unique` both inside `$transaction` and on `P2002` conflict recovery, returning `{ movement, deduplicated: true }`.
  - Writes `MEDICATION_BATCH_RECEIVED` audit log only after transaction commit when `!outcome.deduplicated`.
- **Uncovered behavior in existing tests:** `medications.test.ts` does not explicitly test a mid-transaction failure rollback on receipt or receiving into an existing batch with a conflicting expiry date (`409` guard at lines 435–438).

## Audit 2 — Stock Issues — **PASS**
- **Inspected:** `server/src/services/medication.service.ts` (`issueMedicationStock`, lines 549–639; `applyOutboundBatchDeduction`, lines 517–547).
- **Verified:**
  - Rejects inactive medications (`400`), mismatched `batch.medicationId !== med.id` (`400`), and batches expired as of `input.movementDate` (`batchExpiryIso < input.movementDate`, `400`).
  - Uses atomic conditional `updateMany` on both `MedicationBatch` (`currentQuantityUnits >= decrementUnits`) and `Medication` (`currentStockUnits >= decrementUnits`).
  - Tested in `medications.test.ts` (`Scenario A`: `100` -> two simultaneous `70` issues -> `[201, 400]`, final `30`; `Scenario B`: `30` -> four simultaneous `15` issues -> `[201, 201, 400, 400]`, final `0`; `Scenario C`: idempotency `200` `deduplicated: true`).

## Audit 3 — Adjustments — **PASS WITH LIMITATIONS**
- **Inspected:** `server/src/services/medication.service.ts` (`adjustMedicationStock`, lines 641–750); `shared/src/validators.ts` (`adjustMedicationStockSchema`).
- **Verified:**
  - Separate `POSITIVE_ADJUSTMENT` and `NEGATIVE_ADJUSTMENT` movement types with mandatory `reason` (`min(3)`).
  - Negative adjustments use `applyOutboundBatchDeduction`, preventing negative batch or medication balances.
  - Enforces `idempotencyKey` and writes `MEDICATION_POSITIVE_ADJUSTMENT` / `MEDICATION_NEGATIVE_ADJUSTMENT` audit logs.
- **Limitations / uncovered behavior:**
  1. `adjustMedicationStock` does not check `if (!med.isActive)` (unlike receipt/issue), allowing adjustments on inactive medications.
  2. `medications.test.ts` tests positive and negative adjustment idempotency, while negative-adjustment overdraw rejection was verified by the independent isolated-DB probe (`AUDIT_PROBE_PASSED=true`).

## Audit 4 — Reversals — **PASS WITH LIMITATIONS**
- **Inspected:** `server/src/services/medication.service.ts` (`reverseMedicationMovement`, lines 753–855).
- **Verified:**
  - Preserves original movement unchanged and creates a separate `STOCK_REVERSAL` movement linked via `reversedMovementId @unique`.
  - Rejects reversing a `STOCK_REVERSAL` (`400`) and rejects movements with `batchId === null` (`400`).
  - Duplicate reversal with the same `idempotencyKey` deduplicates (`200`), while a new `idempotencyKey` against an already-reversed movement returns `409 Conflict`.
  - Uses `applyOutboundBatchDeduction` when `reversalDelta < 0` (e.g., reversing a receipt), preventing negative stock.
- **Uncovered behavior in existing tests:** `medications.test.ts` tests reversing `STOCK_ISSUED` (`Scenario D`); reversing `STOCK_RECEIVED` and its negative-stock guard were verified in the isolated-DB probe (`AUDIT_PROBE_PASSED=true`).

## Audit 5 — Unit Consistency — **PASS WITH LIMITATIONS**
- **Inspected:** `shared/src/constants.ts`, `shared/src/healthUnits.ts` (`toMedicationBaseUnits`), `shared/src/validators.ts`, `shared/src/healthUnits.test.ts`.
- **Verified:**
  - `toMedicationBaseUnits` allows only `L -> ML`, `KG -> G`, `G -> MG` (`× 1000`, `hasAtMostThreeDecimals`), rejects `MG <-> ML` and all cross-dimension conversions, rejects `<= 0` and non-integer direct units (`TABLET`, `CAPSULE`, `DOSE`, `VIAL`, `BOTTLE`, `PACK`).
  - `displayQuantity` and `displayUnit` are preserved on `MedicationStockMovement`, while balances and ledger deltas use canonical integer `baseUnit`s.
- **Precision / Overflow Risk:**
  - `positiveMedQuantitySchema` caps `quantity` at `10_000_000` *before* `× 1000` scaling (`10,000,000 L` = `10,000,000,000 ML`). SQLite uses 64-bit signed integers, but a future PostgreSQL migration using 32-bit `INTEGER` (max `2,147,483,647`) would overflow if a scaled quantity exceeded `2,147,483` L/KG/G. Recommend capping post-conversion `baseUnits <= 10_000_000` or using `BigInt` on PostgreSQL migration.

## Audit 6 — Reconciliation — **PASS**
- **Inspected:** `server/src/services/medication.service.ts` (`reconcileMedicationBalances`, lines 898–982).
- **Verified:**
  - Independently sums `quantityDeltaUnits` across all `MedicationStockMovement` rows (receipts, issues, positive/negative adjustments, reversals) grouped by `medicationId` and `batchId`, comparing against `Medication.currentStockUnits` and `MedicationBatch.currentQuantityUnits`.
  - Reports exact `storedBalanceUnits`, `ledgerBalanceUnits`, and `differenceUnits` without modifying stored balances, and writes `MEDICATION_RECONCILIATION_PERFORMED`.
  - Confirmed in `medications.test.ts` (`Scenario E`) and the isolated-DB probe (`AUDIT_PROBE_PASSED=true`: `1000 - 400 + 200 - 100 + 400 = 1100`, deliberate `555` batch corruption detected as `-545` difference and left `555`).

## Audit 7 — Expiry & Low Stock — **PASS WITH LIMITATIONS**
- **Inspected:** `toMedicationItem`, `toBatchItem`, `classifyBatchStatus`, `getMedicationInventorySummary` (`medication.service.ts:75-227, 984-1047`).
- **Verified:**
  - `EXPIRED` (`expiryDate < todayIso`) and `DEPLETED` (`currentQuantityUnits <= 0`) batches are excluded from `usableStockUnits`.
  - `NEAR_EXPIRY` uses the configurable `nearExpiryDays` parameter (default `30`).
  - `issueMedicationStock` checks `batchExpiryIso < input.movementDate` against the transaction date.
  - `isLowStock` evaluates `m.isActive && m.lowStockThresholdUnits !== null && usableStockUnits <= m.lowStockThresholdUnits`.
- **Minor limitation:** `getMedicationInventorySummary` includes batches with `currentQuantityUnits > 0` belonging to inactive medications in `expiryAlerts` (safe for physical disposal awareness, though worth noting).

## Audit 8 — RBAC & Audit Logging — **PASS**
- **Inspected:** `server/src/routes/poultryHealth.routes.ts:300-416`, `server/src/middleware/auth.ts`.
- **Verified:**
  - `ADMIN`: full access including `POST /medications/reconcile`.
  - `MANAGER`: operational access (`reconcile` returns `403`).
  - `WORKER`: read-only (`GET` allowed; all `POST`/`PATCH` return `403`).
  - `DISPATCHER`, `DRIVER`, `CUSTOMER`: `403` on all endpoints.
  - Audit logs are emitted only after `$transaction` succeeds (`if (!outcome.deduplicated)`).

## Audit 9 — Frontend Completeness — **PASS WITH LIMITATIONS**
- **Inspected:** `client/src/features/health/MedicationsTab.tsx` (1,113 lines).
- **Verified:** Supports KPIs, configurable `nearExpiryDays`, low-stock & expiry alerts, medication creation/editing/activation/deactivation, batch modal, Receive/Issue/Adjust/Reverse modals, movement history, `ADMIN`-only reconciliation panel, and loading/empty/error states.
- **Missing UI features (backend supported):**
  1. Movement history view (`MedicationsTab.tsx:364-379`) does not expose search, movement-type, or date-range filter inputs (backend `GET /medications/movements` supports them).
  2. `MedicationBatchesModal` handles `q.isLoading` and empty state, but lacks an explicit `q.isError` error alert.

## Audit 10 — Final Regression Check — **PASS**

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Prisma validation & migrations | `cd server; npx prisma validate; npx prisma migrate status` | `0` | Schema valid; 7 migrations up to date |
| TypeScript check | `npm run typecheck` | `0` | `shared`, `server`, `client` clean |
| Production build | `npm run build` | `0` | `vite build` succeeded |
| Full test suite | `npm test` | `0` | **164/164** (`shared` 17/17, `server` 98/98, `client` 49/49) |
| Isolated stock-integrity probe | `npx tsx -` (temp `scratch/audit-3c4-probe.db`) | `0` | `AUDIT_PROBE_PASSED=true` |

---

## Final Recommendation

**REMEDIATED — Ready for Acceptance** (see `docs/PHASE_3C_4_REMEDIATION_REPORT.md`). All mandatory corrections (post-conversion PostgreSQL `int32` bounds, inactive-medication adjustment guard, active-only operational expiry alerts, `MedicationBatchesModal` error/retry state, movement history filters, and 8 new stock-integrity tests) are implemented and verified (`165/165` automated tests, `6/6` browser E2E, `typecheck`, `build`, `prisma` all exiting `0`). Ready for Phase 3C.5 approval.
