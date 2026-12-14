# Phase 3C.5 — Audit: Treatment Management, Medication Administration & Withdrawal Restrictions

- **Stage:** Phase 3C.5.1 (Discovery & Audit — No code or schema changes made)
- **Baseline:** `main` @ `8115112` (Phase 3C.4 formally accepted; `165/165` tests, `6/6` browser E2E)
- **Scope:** Inspect existing Prisma schema, migrations, shared helpers/validators, medication inventory service, poultry health routes/services, frontend `/health` workspace, and `TodayPage` dashboard integration to identify gaps, risks, and design requirements for Phase 3C.5.

---

## 1. Existing Models & Schema Inspection (`server/prisma/schema.prisma`)

The following Phase 3C.1 foundation models already exist in `server/prisma/schema.prisma` (migration `20261212233221_add_poultry_health_foundation`) and are currently unused by any backend service or UI:

| Model | Lines | Current Fields & Relations | Audit Findings / Gaps |
|---|---:|---|---|
| `Treatment` | 575–614 | `reference` (unique), `flockId`, `houseId`, `incidentId?`, `consultationId?`, `medicationId`, `reason`, `vetInstructionSource`, `prescribingVet?`, `startDate`, `endDate?`, `dosageInstructions`, `administrationMethod`, `frequency`, `responsibleUserId`, `status` (`ACTIVE \| COMPLETED \| DISCONTINUED`), `statusReason?`, `notes?`, `recordedById`. Relations to `Flock`, `House`, `HealthIncident`, `VeterinaryConsultation`, `Medication`, `User`, `TreatmentAdministration[]`, `MedicationStockMovement[]`, `WithdrawalRestriction[]`. | Solid foundation. `houseId` should be derived from `flock.houseId` on creation (consistent with `HealthIncident`). Needs controlled editing rules (cannot change `flockId` or `medicationId` once administrations or stock movements exist). |
| `TreatmentAdministration` | 616–636 | `treatmentId`, `eventType` (`STARTED \| ADMINISTERED \| MODIFIED \| COMPLETED \| DISCONTINUED`), `eventDate`, `quantityIssuedUnits?`, `batchId?`, `stockMovementId?` (unique), `detail`, `notes?`, `recordedById`, `createdAt`. | **Gaps found:** (1) Missing `birdsAdministered Int?` — required to enforce *"Bird counts administered must not exceed the applicable flock population"*. (2) Missing `idempotencyKey String? @unique` — required to guarantee idempotency on administration records directly (including non-stock lifecycle events). (3) Missing `administeredById Int?` (separate from `recordedById`) and `displayQuantity String?` / `displayUnit String?` for human-readable unit preservation. |
| `WithdrawalRestriction` | 638–673 | `flockId`, `treatmentId?`, `medicationId`, `instructionSource`, `prescribingVet?`, `startDate`, `lastAdministrationDate`, `eggWithdrawalDays`, `meatWithdrawalDays`, `eggRestrictionEndDate?`, `meatRestrictionEndDate?`, `vetInstructions?`, `responsibleUserId`, `status` (`ACTIVE \| CLEARED \| SUPERSEDED`), `supersedesRestrictionId?` (unique), `amendmentReason?`, `notes?`, `recordedById`. | **Design gap found:** Rule #9 requires *"Egg and meat withdrawal restrictions must be separate."* Currently, a single row holds both `eggWithdrawalDays`/`eggRestrictionEndDate` and `meatWithdrawalDays`/`meatRestrictionEndDate` under one shared `status`. If egg withdrawal ends on Day 5 while meat withdrawal ends on Day 14, one shared `status` cannot represent independent clearance or amendment. **Recommendation:** Add `restrictionType String @default("EGG")` (`EGG \| MEAT`) and enforce one restriction row per product type (`EGG` or `MEAT`), keeping existing columns intact for backward compatibility. |
| `Medication` / `MedicationBatch` / `MedicationStockMovement` | 486–573 | `Medication` tracks `currentStockUnits`, `baseUnit`, `isActive`. `MedicationBatch` tracks `batchNumber`, `expiryDate`, `currentQuantityUnits`. `MedicationStockMovement` tracks `movementType` (including `TREATMENT_ISSUED`), `treatmentId?`, `idempotencyKey?` (unique), `reversedMovementId?` (unique), `balanceBeforeUnits`, `balanceAfterUnits`. | Already production-hardened in Phase 3C.4. `MedicationStockMovement.treatmentId` and `TREATMENT_ISSUED` are already in place. |
| `HealthIncident` / `VeterinaryConsultation` / `Flock` / `FlockEvent` / `User` | 14–396 | `Flock.status` (`ACTIVE \| COMPLETED \| CULLED \| ARCHIVED`), `Flock.currentPopulation`, `Flock.houseId`. `HealthIncident` and `VeterinaryConsultation` already have `treatments Treatment[]` inverse relations. | `TreatmentAdministration` and `Treatment` must never alter `Flock.currentPopulation` or create `FlockEvent` rows. Administration bird count must validate `1 <= birdsAdministered <= flock.currentPopulation` against an `ACTIVE` flock. |

---

## 2. Existing Shared Helpers, Constants & Validators (`shared/src/`)

- **Withdrawal Date Helper (`shared/src/healthUnits.ts`, lines 55–91):**
  - `calculateWithdrawalEndDate(lastAdministrationDate, withdrawalDays)`: returns `null` when `withdrawalDays === 0`, otherwise UTC `YYYY-MM-DD` equal to `lastAdministrationDate + withdrawalDays` (inclusive end date).
  - `isDateWithdrawalRestricted(checkDate, inclusiveEndDate)`: returns `checkDate <= inclusiveEndDate`.
  - **Audit note:** The helper is already implemented, UTC-safe, and tested (`shared/src/healthUnits.test.ts`). No duplicate date helper should be created.
- **Constants (`shared/src/constants.ts`):**
  - `TREATMENT_STATUSES = ['ACTIVE', 'COMPLETED', 'DISCONTINUED']`
  - `TREATMENT_EVENT_TYPES = ['STARTED', 'ADMINISTERED', 'MODIFIED', 'COMPLETED', 'DISCONTINUED']`
  - `WITHDRAWAL_STATUSES = ['ACTIVE', 'CLEARED', 'SUPERSEDED']`
  - `MEDICATION_MOVEMENT_TYPES` already includes `'TREATMENT_ISSUED'`.
  - **Gap:** Add `WITHDRAWAL_RESTRICTION_TYPES = ['EGG', 'MEAT'] as const`.
- **Validators (`shared/src/validators.ts`, lines 992–1091):**
  - `createTreatmentSchema` exists.
  - `updateTreatmentStatusSchema` exists.
  - `createWithdrawalRestrictionSchema` exists (validates `lastAdministrationDate >= startDate`, non-zero days, and required `vetInstructions`).
  - **Gaps found:**
    1. No `updateTreatmentSchema` for editing treatment details (Stage 3C.5.2).
    2. `recordTreatmentAdministrationSchema` currently accepts `quantityIssuedUnits` (raw integer) instead of `quantity` + `unit` (validated via `toMedicationBaseUnits`), lacks `birdsAdministered`, and lacks `administeredById`.
    3. No query schemas (`treatmentListQuerySchema`, `withdrawalListQuerySchema`) or withdrawal lifecycle schemas (`clearWithdrawalRestrictionSchema`, `amendWithdrawalRestrictionSchema`).

---

## 3. Existing Backend Services & Routes (`server/src/`)

- **Medication Deduction (`server/src/services/medication.service.ts`):**
  - `applyOutboundBatchDeduction(tx, { medicationId, batchId, decrementUnits })` (lines 525–555) already performs atomic conditional `updateMany` on `MedicationBatch` and `Medication` inside a Prisma transaction, preventing negative stock under concurrency.
  - **Gap:** `applyOutboundBatchDeduction`, `resolveBaseQuantity`, `runWithLockRetry`, and `isP2002` are currently private to `medication.service.ts`. Exporting a dedicated transactional helper `deductMedicationForTreatmentInTx(tx, params)` avoids duplicating stock-deduction logic in `treatment.service.ts` and guarantees `TREATMENT_ISSUED` movements follow the exact same ledger, expiry, active-medication, and `int32` rules as `issueMedicationStock`.
- **Poultry Health Service & Routes (`poultryHealth.service.ts`, `poultryHealth.routes.ts`):**
  - Routes follow `/api/poultry-health/*` with `requireAuth` and `requireRole('ADMIN', 'MANAGER', 'WORKER')` for `GET` and `requireRole('ADMIN', 'MANAGER')` for `POST`/`PATCH`.
  - `getPoultryHealthSummary(days)` (lines 673–772) currently aggregates incidents, observations, mortality, and consultations, with no treatment or withdrawal counts yet.

---

## 4. Existing Frontend Workspace & Dashboard (`client/src/`)

- **Health Workspace (`client/src/pages/HealthPage.tsx`):**
  - Single tabbed page at `/health` with 6 tabs: `overview`, `incidents`, `observations`, `consultations`, `vaccinations`, `medications`.
  - **Integration plan:** Add a 7th tab `treatments` (`Treatments & Withdrawals`) and surface active treatments and active egg/meat withdrawals on the `overview` tab.
- **Today Dashboard (`client/src/pages/TodayPage.tsx`):**
  - Currently displays `healthSummary`, `vaccinationSummary`, and `medicationSummary`, plus a pending line item `'Procurement & vaccinations/treatments'` (`'Scheduled for Phase 3C.3–3E'`).
  - **Integration plan:** Surface active treatments and active egg/meat withdrawal counts/alerts in `TodayPage.tsx` via the live summary API (without implementing automatic sales blocking, per Rule #14).

---

## 5. Key Risks Identified

1. **Partial stock deduction on failed administration:** Mitigated by executing stock deduction (`MedicationBatch` + `Medication` + `MedicationStockMovement`) and `TreatmentAdministration` creation inside a single `prisma.$transaction` with `runWithLockRetry`.
2. **Duplicate administration on retry/double-click:** Mitigated by requiring `idempotencyKey` on administration posts and enforcing `@unique` on both `TreatmentAdministration.idempotencyKey` and `MedicationStockMovement.idempotencyKey`.
3. **Conflated egg vs. meat withdrawal state:** Mitigated by adding `restrictionType` (`EGG` | `MEAT`) and creating separate `WithdrawalRestriction` records for egg and meat withdrawals.
4. **Stock issue vs. actual administration confusion:** Mitigated by keeping `STOCK_ISSUED` (general inventory issue in `MedicationsTab`) distinct from `TREATMENT_ISSUED` (created exclusively when a `TreatmentAdministration` deducts stock for an active flock treatment).
5. **Flock population side effects:** Mitigated by ensuring `Treatment` and `TreatmentAdministration` never touch `Flock.currentPopulation` or `FlockEvent`.
