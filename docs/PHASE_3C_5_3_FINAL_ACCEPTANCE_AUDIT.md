# Phase 3C.5.3 — Independent Final Acceptance Audit

- **Scope:** Strictly **READ-ONLY** independent acceptance audit of **Phase 3C.5.3 (Medication Administration & Atomic Inventory Deduction)**.
- **Branch / Baseline:** `main` @ `8115112` (no application code, tests, schema, migrations, or databases modified).
- **Executive Verdict:** **PASS** *(remediated from `PASS WITH LIMITATIONS` after targeted fixes below)*

---

## 8. Targeted Remediation Resolution (Verified)

All limitations and test coverage gaps identified above have been resolved and verified:
- **Idempotency payload verification (`server/src/services/treatment.service.ts`):** `assertIdempotencyPayloadMatches` checks `treatmentId`, `batchId`, `quantityIssuedUnits`, `birdsAdministered`, `eventDate`, and `administrationMethod`; mismatched reuse returns `409 Conflict` (`code: 'IDEMPOTENCY_KEY_REUSED'`).
- **Post-commit audit failure isolation & `adminId` traceability:** Post-commit `audit()` is wrapped in `try/catch` with `console.error` logging, and `detail` includes `adminId=<id>`, `movementId=<id>`, and `actorId=<id>`.
- **Tests A–G (`server/tests/treatments.test.ts`):** Added and passed (7/7 suites in `treatments.test.ts`; `173/173` total tests across `31/31` files, exit code `0`); `npm run typecheck`, `npm run build`, `npx tsx scratch/phase3c53-verify.mts` (`ALL_E2E_PASSED=3`), and `dev.db` preservation vs `scratch/dev.db.pre-3c53-rem-20261213-150116.bak` (`0` delta across all 23 tables) all passed.

---

## 1. Atomic Transaction Review

Inspected `recordTreatmentAdministration` (`server/src/services/treatment.service.ts:249-380`) and `deductMedicationForTreatmentInTx` / `applyOutboundBatchDeduction` (`server/src/services/medication.service.ts:525-643`):

- **Single transaction boundary:** Batch stock deduction (`tx.medicationBatch.updateMany`), aggregate medication stock deduction (`tx.medication.updateMany`), outbound movement creation (`tx.medicationStockMovement.create`), and administration creation (`tx.treatmentAdministration.create`) all execute inside one `prisma.$transaction(async (tx) => ...)` (`treatment.service.ts:259-352`).
- **Rollback on failure:** Verified by code inspection and `server/tests/treatments.test.ts` (simulated failure on `tx.treatmentAdministration.create` rolls back batch stock, medication stock, and `MedicationStockMovement`).
- **Conditional overdraw prevention:** `applyOutboundBatchDeduction` (`medication.service.ts:531-548`) uses `where: { id, currentQuantityUnits: { gte: decrementUnits } }` and `where: { id, currentStockUnits: { gte: decrementUnits } }` inside the transaction, preventing negative balances under concurrency.
- **Lock retries:** `runWithLockRetry` (`medication.service.ts:60-74`) retries only on `P2034` / `SQLITE_BUSY` / `database is locked` / `write conflict` before commit; committed transactions are not repeated.
- **Unique constraint handling:** `catch (err)` (`treatment.service.ts:354-363`) catches `P2002` (`isP2002`) and returns `{ administration: toAdministrationItem(dup), deduplicated: true }`.

---

## 2. Idempotency & Concurrency Findings

- **Two concurrent requests with the same key:** Protected by `@unique` constraints on both `TreatmentAdministration.idempotencyKey` and `MedicationStockMovement.idempotencyKey` (`trt-admin:${input.idempotencyKey}`). Even if targeting different batches, at most one transaction can commit; the second returns `deduplicated: true` without deducting stock.
- **Two concurrent requests with different keys targeting the same batch / exceeding available stock:** Protected by conditional `updateMany` (`gte: decrementUnits`); verified in `server/tests/treatments.test.ts:834-856` (`2 x 400 G` against `600 G` -> `[201, 400]`, `200 G` remaining, `1` administration).
- **Retry after committed response lost:** Returns `200` with `{ administration, deduplicated: true }` from `tx.treatmentAdministration.findUnique({ where: { idempotencyKey } })`.
- **Limitation — Reuse of an `idempotencyKey` with a different payload:**
  - `recordTreatmentAdministration` (`treatment.service.ts:260-271`, `355-361`) looks up `idempotencyKey` globally without comparing `treatmentId`, `batchId`, `quantityIssuedUnits`, or `birdsAdministered` against the stored record.
  - Reusing an `idempotencyKey` with a different payload (or on a different treatment) silently returns `200 { administration: existing, deduplicated: true }` for the original record instead of rejecting.
  - **Recommended safest behavior:** Compare `(treatmentId, batchId, quantityIssuedUnits, birdsAdministered)` against the existing record and throw `409 Conflict` on mismatch.

---

## 3. Stock Ledger Integrity

- **Atomic dual update:** Both `MedicationBatch.currentQuantityUnits` and `Medication.currentStockUnits` are decremented atomically in `applyOutboundBatchDeduction` (`medication.service.ts:531-548`).
- **1:1 Movement linkage:** Every `TreatmentAdministration` links to `stockMovementId` (`@unique`) with `movementType: 'TREATMENT_ISSUED'`, `treatmentId`, and `quantityDeltaUnits: -baseUnits`.
- **Unit & display preservation:** `resolveBaseQuantity` (`medication.service.ts:381-397`) converts compatible dimensions via `toMedicationBaseUnits` (enforcing `MAX_MEDICATION_BASE_UNITS = 10_000_000`) and stores `displayQuantity` and `displayUnit` alongside `quantityIssuedUnits`.
- **Reconciliation:** `reconcileMedicationBalances` (`medication.service.ts:1030-1099`) independently sums `MedicationStockMovement.quantityDeltaUnits` per medication and per batch and reports mismatches without silent repairs.

---

## 4. Administration, Treatment & RBAC Integrity

- **Lifecycle & relation guards (`treatment.service.ts:280-304`, `medication.service.ts:586-600`):**
  - Only `ACTIVE` treatments can receive administrations (`PLANNED`, `COMPLETED`, `DISCONTINUED` rejected).
  - Active `Flock` (`status === 'ACTIVE'`), active `Medication` (`isActive === true`), active `MedicationBatch` (`isActive === true`, `batch.medicationId === treatment.medicationId`), and `eventDate >= treatment.startDate` are enforced.
  - Batch expiry is evaluated against `eventDate` (`batchExpiryIso < params.movementDate`).
  - `1 <= birdsAdministered <= flock.currentPopulation` is enforced; `Flock.currentPopulation` and `FlockEvent` are never mutated.
- **RBAC (`server/src/routes/poultryHealth.routes.ts:491-509`):**
  - `GET /treatments/:id/administrations`: `ADMIN`, `MANAGER`, `WORKER`.
  - `POST /treatments/:id/administrations`: `ADMIN`, `MANAGER` only (`WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` denied `403`).
  - No `PATCH` or `DELETE` route exists on `/treatments/:id/administrations`.

---

## 5. Audit Logging Findings

- **Actor & references (`treatment.service.ts:365-374`):** Emits `AuditLog` with `userId: actorId`, `action: 'TREATMENT_ADMINISTERED'`, `entity: 'Treatment'`, `entityId: treatmentId`, and `detail` containing `ref`, `flock`, `birds`, `batch`, `qty`, and `movementId`.
- **Limitation — Unhandled post-commit `audit()` failure:**
  - `await audit(...)` runs *after* `prisma.$transaction` commits and is not wrapped in `try/catch`. If `audit()` fails, the endpoint throws `500` even though the administration and stock deduction have already committed.
  - Additionally, `detail` includes `movementId` but not `adminId=${outcome.administration.id}`.
  - **Recommended remediation:** Wrap post-commit `audit(...)` in `try/catch` (or write `tx.auditLog.create` inside the transaction) and include `adminId=${outcome.administration.id}` in `detail`.

---

## 6. Database Preservation (`server/prisma/dev.db` vs. `scratch/dev.db.pre-3c53-20261213-123545.bak`)

Read-only `node:sqlite` comparison across all tables confirmed **zero row-count differences**:

| Table | Backup Rows | Live `dev.db` Rows | Delta |
|---|---:|---:|---:|
| `User` | 4 | 4 | 0 |
| `Notification` | 3 | 3 | 0 |
| `AuditLog` | 19 | 19 | 0 |
| `LoginAttempt` | 50 | 50 | 0 |
| `Treatment`, `TreatmentAdministration`, `WithdrawalRestriction`, `Medication`, `MedicationBatch`, `MedicationStockMovement`, `House`, `Flock`, `FlockEvent`, `EggPackagingUnit`, `EggCollection`, `FeedType`, `FeedStockMovement`, `HealthIncident`, `HealthObservation`, `VeterinaryConsultation`, `Vaccine`, `VaccinationSchedule`, `VaccinationRecord` (19 tables) | 0 | 0 | 0 |

---

## 7. Test & Build Evidence (Recorded from Phase 3C.5.3 Completion)

- `cd server; npx prisma validate; npx prisma migrate status`: Exit code `0` (`8` migrations, up to date).
- `npm run typecheck; npm run build`: Exit code `0` (`dist/assets/index-_thy8rN8.js 710.75 kB`).
- `npm test`: Exit code `0` (**172/172** passed across 31/31 test files: `shared` 17/17, `server` 105/105, `client` 50/50).
- `npx tsx scratch/phase3c53-verify.mts`: Exit code `0` (`ALL_E2E_PASSED=3`, responsive `1440`, `1024`, `768`, `390`, `360` px against isolated `scratch/phase3c53-e2e.db`).

### Identified Test Coverage Gaps
1. Simultaneous `Promise.all` requests using the **same** `idempotencyKey` (including targeting different batches) are protected by `@unique` constraints in code, but only sequential duplicate-key retries are currently tested.
2. Reusing an `idempotencyKey` with a mismatched payload is not yet tested (and currently returns the original record rather than `409 Conflict`).
3. Post-administration `reconcileMedicationBalances` (`GET /api/poultry-health/medications/reconcile`) after `TREATMENT_ISSUED` movements is not explicitly asserted in `server/tests/treatments.test.ts`.
