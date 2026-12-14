# Ziwani Management — Phase 3C.1 Independent Implementation Review & Acceptance Gate

**Review Type:** Read-only independent technical review (no application code, schema, migrations, tests, or database records modified)  
**Date:** 2026-12-13  
**Reviewed Milestone:** Phase 3C.1 — Database Foundation & Shared Validation  
**Overall Recommendation:** **PASS — Approve Phase 3C.2 (Health Monitoring & Veterinary Consultations)**  

---

## 1. Summary Matrix

| Area | Classification | Notes |
|---|---|---|
| Mortality Integrity | **PASS** | `HealthObservation.flockEventId @unique` prevents double-counting; no second population-decrement path exists. |
| Medication Unit Safety | **PASS WITH LIMITATIONS** | `ML` vs `MG` cross-conversion is blocked; minor JSDoc vs implementation mismatch on `G -> MG` and no standalone `<= 0` guard in `toMedicationBaseUnits`. |
| Withdrawal Period Correctness | **PASS WITH LIMITATIONS** | Inclusive UTC `YYYY-MM-DD` semantics work as specified; `isDateWithdrawalRestricted` lacks format validation for non-`YYYY-MM-DD` inputs. |
| Medication Ledger Integrity | **PASS WITH LIMITATIONS** | Schema enforces `idempotencyKey @unique`, `reversedMovementId @unique`, and `ON DELETE RESTRICT`; atomic deductions & reconciliation must be enforced in Phase 3C.4 services. |
| Database Preservation | **PASS** | Read-only SQLite comparison across all 11 existing tables matches the pre-3C.1 backup 100%. |
| Test & Build Evidence | **PASS** | `153/153` tests, `typecheck`, `build`, `prisma validate`, and `prisma migrate status` all exit `0`. |

---

## 2. Mortality Integrity — **PASS**

### Verified Evidence
- **`HealthObservation` (`server/prisma/schema.prisma`, `migration.sql:30-46, 299`):**
  - Contains `flockEventId Int? @unique` (`CREATE UNIQUE INDEX "HealthObservation_flockEventId_key"`). A single `FlockEvent` cannot be linked to more than one `HealthObservation`, preventing double-counting.
  - `HealthObservation` has no mechanism to mutate `Flock.currentPopulation`.
- **Authoritative Mortality Path (`server/src/services/flockService.ts:386-505`):**
  - `recordFlockMortality` -> `applyPopulationChange` remains the sole path that decrements `Flock.currentPopulation` (using atomic `updateMany` with `currentPopulation >= dec` inside `prisma.$transaction`) and appends an immutable `MORTALITY` `FlockEvent`.
  - Phase 3C.2 will extract `applyPopulationChangeTx(tx, ...)` so creating a `HealthObservation` with new mortality executes inside one database transaction—any failure rolls back both `FlockEvent` and `HealthObservation`.
- **Historical Immutability:** `FlockEvent` has no update or delete endpoints (`server/src/routes/flocks.routes.ts`).

---

## 3. Medication Unit Safety — **PASS WITH LIMITATIONS**

### Verified Evidence (`shared/src/healthUnits.ts:1-41`, `shared/src/constants.ts`, `shared/src/validators.ts`)
- **Dimensionally Safe Conversions:**
  - `L -> ML` (`1 L = 1,000 ML`) and `KG -> G` (`1 kg = 1,000 G`) are allowed with `hasAtMostThreeDecimals` + `Math.round`.
  - `ML` vs `MG` (or `L` -> `G`, `KG` -> `ML`) is **strictly rejected** (`throw new Error(...)`).
  - `TABLET` and `DOSE` require `Number.isInteger(quantity)` and exact unit match (`inputUnit === targetBaseUnit`).
  - Zod `positiveUnitsSchema` enforces `int().positive().max(10_000_000)` at the API boundary, preventing negative/zero quantities and integer overflow.
- **Limitations Found (Deferrable to Phase 3C.4):**
  1. **JSDoc vs Code Mismatch (`shared/src/healthUnits.ts:13` vs `34-36`):** The JSDoc comment documents `- g -> MG (1 g = 1,000 MG)`, but `toMedicationBaseUnits(1, 'G', 'MG')` currently throws `Input unit G does not match medication base unit MG.` because `'G'` is not handled as a scaled input unit when `targetBaseUnit === 'MG'`.
  2. **Helper-Level Positive Check:** `toMedicationBaseUnits` itself does not reject `<= 0` quantities (it relies on Zod `positiveUnitsSchema` at the validation layer).
  3. **Formulation Concentration:** `Medication` does not store a concentration factor (e.g., `mg/mL`); this is acceptable because each `Medication` fixes one canonical integer `baseUnit` (`ML | MG | G | TABLET | DOSE`) for inventory tracking.

---

## 4. Withdrawal Period Correctness — **PASS WITH LIMITATIONS**

### Verified Evidence (`shared/src/healthUnits.ts:43-79`, `shared/src/validators.ts`, `server/prisma/schema.prisma`)
- **Inclusive UTC Semantics (`calculateWithdrawalEndDate`):**
  - Normalizes `lastAdministrationDate` to `${lastAdministrationDate}T00:00:00.000Z` and validates calendar round-trip (`dt.toISOString().slice(0, 10) === lastAdministrationDate`), preventing timezone drift or invalid dates like `2026-02-30`.
  - Concrete examples verified against the code and `shared/src/healthUnits.test.ts`:
    - `calculateWithdrawalEndDate('2026-12-01', 0)` -> `null` (zero-day withdrawal = no restriction).
    - `calculateWithdrawalEndDate('2026-12-01', 7)` -> `'2026-12-08'` (**inclusive**).
    - `isDateWithdrawalRestricted('2026-12-01', '2026-12-08')` -> `true` (restricted).
    - `isDateWithdrawalRestricted('2026-12-08', '2026-12-08')` -> `true` (last restricted day).
    - `isDateWithdrawalRestricted('2026-12-09', '2026-12-08')` -> `false` (eligible).
- **Separate Egg & Meat Restrictions & History:**
  - `WithdrawalRestriction` stores separate `eggWithdrawalDays`/`eggRestrictionEndDate` and `meatWithdrawalDays`/`meatRestrictionEndDate`, plus `instructionSource`, `lastAdministrationDate`, `responsibleUserId`, and `supersedesRestrictionId Int? @unique` for non-destructive amendment chains.
  - `EggCollection` has **no** authoritative restriction boolean; future sales enforcement can query `WithdrawalRestriction` by `(flockId, status = 'ACTIVE', eggRestrictionEndDate >= collectionDate)` without altering historical `EggCollection` records.
- **Limitation Found (Deferrable to Phase 3C.5):**
  - `isDateWithdrawalRestricted(checkDate, inclusiveEndDate)` (`shared/src/healthUnits.ts:73-79`) performs raw string comparison `checkDate <= inclusiveEndDate` without validating that `checkDate` is `YYYY-MM-DD`. Passing a full ISO timestamp (e.g., `'2026-12-08T10:00:00.000Z'`) would evaluate `'2026-12-08T10:00:00.000Z' <= '2026-12-08'` as `false`. Phase 3C.5 must enforce strict `YYYY-MM-DD` validation/normalization on `checkDate`.

---

## 5. Medication Ledger Integrity — **PASS WITH LIMITATIONS**

- **Database Guarantees (`server/prisma/schema.prisma`, `migration.sql`):**
  - `MedicationBatch`: `@@unique([medicationId, batchNumber])` and indexed `expiryDate` (`MedicationBatch_expiryDate_idx`) allow identifying expired batches.
  - `MedicationStockMovement`: `idempotencyKey String? @unique` prevents duplicate movements; `reversedMovementId Int? @unique` ensures a movement can be reversed at most once; `ON DELETE RESTRICT` on `medicationId` and `recordedById` prevents deleting referenced medications or users.
- **Required Service-Layer Enforcement (Phase 3C.4):**
  - Atomic conditional `updateMany` (`currentQuantityUnits >= qty` and `currentStockUnits >= qty`) inside `$transaction` for concurrency safety.
  - Non-mutating `reconcileMedicationBalances()` comparing `SUM(quantityDeltaUnits)` against `Medication.currentStockUnits`.
  - No `PATCH` or `DELETE` endpoints on `MedicationStockMovement`, and mandatory `idempotencyKey` on stock mutations.

---

## 6. Database Preservation (Read-Only Comparison) — **PASS**

Read-only SQLite query comparison (`sqlite3.connect("file:...?mode=ro", uri=True)`) between `scratch/dev.db.pre-3c1-20261213-022951.bak` and `server/prisma/dev.db`:

| Table | Backup Rows | Live `dev.db` Rows | Status |
|---|---:|---:|---|
| `User` | 4 | 4 | Identical |
| `LoginAttempt` | 49 | 49 | Identical |
| `AuditLog` | 18 | 18 | Identical |
| `Notification` | 3 | 3 | Identical |
| `House` | 0 | 0 | Identical |
| `Flock` | 0 | 0 | Identical |
| `FlockEvent` | 0 | 0 | Identical |
| `EggPackagingUnit` | 0 | 0 | Identical |
| `EggCollection` | 0 | 0 | Identical |
| `FeedType` | 0 | 0 | Identical |
| `FeedStockMovement` | 0 | 0 | Identical |

---

## 7. Independent Verification Runs

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Prisma schema & migrations | `cd server; npx prisma validate; npx prisma migrate status` | `0` | Schema valid; 5 migrations up to date |
| TypeScript check | `npm run typecheck` | `0` | `shared`, `server`, `client` clean |
| Production build | `npm run build` | `0` | `vite build` succeeded |
| Full test suite | `npm test` | `0` | **153/153** (`shared` 17/17, `server` 89/89, `client` 47/47) |

---

## 8. Recommendations & Next Step

- **Critical Issues:** None.
- **Deferrable Fixes (address before or during Phase 3C.4/3C.5):**
  1. Align `toMedicationBaseUnits` JSDoc vs `'G' -> 'MG'` support and add a `quantity > 0` check if used outside Zod.
  2. Enforce `YYYY-MM-DD` validation on `checkDate` in `isDateWithdrawalRestricted`.
- **Gate Decision:** **Approve Phase 3C.2 — Health Monitoring & Veterinary Consultations.**
