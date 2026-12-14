# Phase 3C.5 — Implementation Plan: Treatment Management, Medication Administration & Withdrawal Restrictions

- **Prerequisite:** Phase 3C.5.1 Audit ([PHASE_3C_5_AUDIT.md](file:///c:/Users/Administrator/Documents/ziwani%20management%20sys/docs/PHASE_3C_5_AUDIT.md))
- **Status:** Proposed for approval (Do NOT implement until approved)

---

## 1. Proposed Data Relationships & Schema Changes

### 1.1 Minimal Additive Schema Changes (Next Migration)
1. **`TreatmentAdministration` additions:**
   - `birdsAdministered Int?` — required (`>= 1` and `<= flock.currentPopulation`) when `eventType === 'ADMINISTERED'`.
   - `administeredById Int?` — optional FK to `User` (defaults to `recordedById`), with relation `"TreatmentAdministeredBy"`.
   - `displayQuantity String?` and `displayUnit String?` — preserves human-entered dose quantity/unit alongside `quantityIssuedUnits` (base units).
   - `idempotencyKey String? @unique` — enforces idempotency directly on administration records.
2. **`WithdrawalRestriction` additions:**
   - `restrictionType String @default("EGG")` — `'EGG' | 'MEAT'`, enforcing separate egg and meat withdrawal records.
   - `clearedAt DateTime?`, `clearedById Int?`, `clearanceReason String?` — auditable manual clearance metadata when a restriction is cleared early/explicitly, with relation `"WithdrawalClearedBy"`.
   - `@@index([flockId, restrictionType, status])` for fast active egg/meat lookup per flock.

### 1.2 Relationship Overview
- `Flock (1) ──< (N) Treatment` (also linked to `House`, `Medication`, `HealthIncident?`, `VeterinaryConsultation?`, `responsibleUser`, `recordedBy`).
- `Treatment (1) ──< (N) TreatmentAdministration` (append-only lifecycle & dose events; `ADMINISTERED` events optionally link `1:1` to `MedicationStockMovement` via `stockMovementId @unique` and `MedicationBatch` via `batchId`).
- `Treatment (1) ──< (N) WithdrawalRestriction` (each restriction is strictly `EGG` or `MEAT`, linked to `Flock`, `Medication`, `Treatment?`, and optional `supersedesRestrictionId @unique` chain).

---

## 2. API Endpoint Design (`/api/poultry-health`)

All endpoints sit under `/api/poultry-health` with `requireAuth`.

| Method | Path | Roles | Purpose |
|---|---|---|---|
| `GET` | `/treatments` | `ADMIN`, `MANAGER`, `WORKER` | List treatments with filters (`search`, `flockId`, `medicationId`, `incidentId`, `status`, `page`, `pageSize`) |
| `GET` | `/treatments/:id` | `ADMIN`, `MANAGER`, `WORKER` | Get treatment detail including `administrations[]`, linked `withdrawals[]`, and `stockMovements[]` |
| `POST` | `/treatments` | `ADMIN`, `MANAGER` | Create treatment for an `ACTIVE` flock & `ACTIVE` medication; records initial `STARTED` administration event + audit log |
| `PATCH` | `/treatments/:id` | `ADMIN`, `MANAGER` | Edit treatment metadata (`reason`, `vetInstructionSource`, `prescribingVet`, `endDate`, `dosageInstructions`, `administrationMethod`, `frequency`, `responsibleUserId`, `notes`); records `MODIFIED` event + audit log |
| `PATCH` | `/treatments/:id/status` | `ADMIN`, `MANAGER` | Transition status (`ACTIVE -> COMPLETED \| DISCONTINUED`) with required `statusReason`; records `COMPLETED`/`DISCONTINUED` event + audit log |
| `POST` | `/treatments/:id/administrations` | `ADMIN`, `MANAGER` | Record `ADMINISTERED` event: validates `ACTIVE` treatment & `ACTIVE` flock, `1 <= birdsAdministered <= flock.currentPopulation`, optional atomic `MedicationBatch` deduction (`TREATMENT_ISSUED`), idempotency, and audit log |
| `GET` | `/withdrawals` | `ADMIN`, `MANAGER`, `WORKER` | List withdrawal restrictions with filters (`flockId`, `treatmentId`, `medicationId`, `restrictionType`, `status`, `activeOnDate`, `page`, `pageSize`) |
| `POST` | `/withdrawals` | `ADMIN`, `MANAGER` | Create separate `EGG` and/or `MEAT` withdrawal restriction(s) from explicit veterinary instructions; computes inclusive UTC end date via `calculateWithdrawalEndDate` |
| `PATCH` | `/withdrawals/:id/clear` | `ADMIN`, `MANAGER` | Explicitly clear an `ACTIVE` restriction with required `clearanceReason` + audit log |
| `POST` | `/withdrawals/:id/amend` | `ADMIN`, `MANAGER` | Create superseding restriction (same `restrictionType`, `supersedesRestrictionId`), mark prior `SUPERSEDED` atomically + audit log |
| `GET` | `/treatments/summary` | `ADMIN`, `MANAGER`, `WORKER` | Active treatments count, administrations in period, active `EGG` withdrawals, active `MEAT` withdrawals, and expiring-soon alerts |

---

## 3. Transaction Boundaries & Idempotency Strategy

### 3.1 Atomic Administration + Stock Deduction (`POST /treatments/:id/administrations`)
1. Run inside `runWithLockRetry(() => prisma.$transaction(async (tx) => { ... }))`, catching `P2002` on `idempotencyKey`.
2. **Idempotency check first:** Look up `TreatmentAdministration` by `idempotencyKey`. If found, return `{ administration, deduplicated: true }` without touching stock.
3. **Pre-checks:**
   - Treatment exists and `treatment.status === 'ACTIVE'`.
   - Flock exists and `flock.status === 'ACTIVE'`.
   - `birdsAdministered` is an integer `>= 1` and `<= flock.currentPopulation`.
   - `eventDate` is valid UTC `YYYY-MM-DD` and `>= treatment.startDate`.
4. **Optional atomic stock deduction** (when `batchId` / `quantity` / `unit` are provided):
   - Call exported `deductMedicationForTreatmentInTx(tx, { medicationId: treatment.medicationId, batchId, quantity, unit, movementDate: eventDate, treatmentId: treatment.id, referenceNo: treatment.reference, idempotencyKey: \`treat-admin:${idempotencyKey}\`, reason, notes, actorId })`.
   - Enforces: `Medication.isActive === true`, `batch.medicationId === treatment.medicationId`, `batch.expiryDate >= eventDate`, dimensionally safe unit conversion (`toMedicationBaseUnits`), and atomic conditional `updateMany` (`currentQuantityUnits >= baseUnits`).
   - Any failure rolls back the entire transaction—zero partial deductions.
5. **Create `TreatmentAdministration`** linked to `stockMovementId`, `batchId`, `quantityIssuedUnits`, `displayQuantity`, `displayUnit`, `birdsAdministered`, `administeredById`, and `idempotencyKey`.
6. **Audit log** emitted *after* transaction commit (only when `!deduplicated`).

---

## 4. Withdrawal Date Calculations & Boundary Cases

- Reuse `calculateWithdrawalEndDate(lastAdministrationDate, withdrawalDays)` and `isDateWithdrawalRestricted(checkDate, inclusiveEndDate)` from [healthUnits.ts](file:///c:/Users/Administrator/Documents/ziwani%20management%20sys/shared/src/healthUnits.ts).
- **Inclusive UTC boundary:**
  - Example: `lastAdministrationDate = "2026-12-13"`, `eggWithdrawalDays = 5` -> `eggRestrictionEndDate = "2026-12-18"`.
  - On `"2026-12-18"`: `isDateWithdrawalRestricted("2026-12-18", "2026-12-18") === true` (still restricted).
  - On `"2026-12-19"`: `isDateWithdrawalRestricted("2026-12-19", "2026-12-18") === false` (eligible).
- **Zero withdrawal days:** Returns `null`; no restriction row is created for a product with `0` days.
- **Separate egg & meat enforcement:** When a user submits both `eggWithdrawalDays > 0` and `meatWithdrawalDays > 0`, the backend creates **two** independent `WithdrawalRestriction` rows (`restrictionType: 'EGG'` and `restrictionType: 'MEAT'`) inside one transaction, so each has its own lifecycle (`ACTIVE`, `CLEARED`, `SUPERSEDED`) and end date.
- **No automatic sales blocking:** Per Rule #14, withdrawal restrictions are surfaced as operational status, badges, and alerts only.

---

## 5. RBAC Matrix

| Capability | ADMIN | MANAGER | WORKER | DISPATCHER / DRIVER / CUSTOMER |
|---|---|---|---|---|
| View treatments, administrations, withdrawals & summaries | Allow | Allow | Allow (read-only) | Deny (`403`) |
| Create / edit / close / discontinue treatments | Allow | Allow | Deny (`403`) | Deny (`403`) |
| Record medication administration (with stock deduction) | Allow | Allow | Deny (`403`) | Deny (`403`) |
| Create / clear / amend withdrawal restrictions | Allow | Allow | Deny (`403`) | Deny (`403`) |

---

## 6. Audit Logging Requirements

Emit `AuditLog` entries (with `userId`, `action`, `entity`, `entityId`, `detail`, `ipAddress`) for:
- `TREATMENT_CREATED`, `TREATMENT_UPDATED`, `TREATMENT_COMPLETED`, `TREATMENT_DISCONTINUED`
- `TREATMENT_ADMINISTERED` (including `treatmentId`, `flockId`, `birdsAdministered`, `batchId`, `quantityIssuedUnits`, `stockMovementId`)
- `WITHDRAWAL_CREATED`, `WITHDRAWAL_CLEARED`, `WITHDRAWAL_AMENDED`

---

## 7. Frontend Screens & Workflows

- **7th Tab on `/health` (`TreatmentsTab.tsx`):**
  - Summary strip: Active Treatments, Administrations (14d), Flocks Under Egg Withdrawal, Flocks Under Meat Withdrawal.
  - **Treatments sub-view:** Filterable table (search, flock, status) + `New Treatment` modal, `TreatmentDetailModal` (timeline of `TreatmentAdministration` events, linked `WithdrawalRestriction`s, edit/status actions, and `Record Administration` modal with batch selector, quantity + compatible unit, birds administered, and idempotency key).
  - **Withdrawals sub-view:** Separate Egg & Meat withdrawal cards/table showing active status, inclusive end date, veterinary instruction source, `Clear` modal, and `Amend` modal.
  - `WORKER` sees read-only views with all mutation buttons hidden.
- **Dashboard Integration (`HealthPage` Overview & `TodayPage`):**
  - Surface active treatments and active egg/meat withdrawal alerts cleanly, replacing the `'Procurement & vaccinations/treatments'` pending placeholder text on `TodayPage`.

---

## 8. Ordered Implementation Stages (3C.5.2 – 3C.5.6)

| Stage | Scope | Verification Gate |
|---|---|---|
| **3C.5.2** *(Complete)* | `TREATMENT_STATUSES` (`PLANNED \| ACTIVE \| COMPLETED \| DISCONTINUED`), `updateTreatmentSchema`, `treatment.service.ts` CRUD + status + `STARTED`/`MODIFIED`/`COMPLETED`/`DISCONTINUED` history + routes + `TreatmentsTab` UI + tests + E2E | `npm test` (`169/169`), `npm run typecheck`, `npm run build`, `phase3c52-verify.mts` (`ALL_E2E_PASSED=5`), `dev.db` preserved |
| **3C.5.3** *(Complete)* | Exported `deductMedicationForTreatmentInTx` from `medication.service.ts`; added `TreatmentAdministration` migration `20261213093615_add_treatment_administration_fields`; implemented `recordTreatmentAdministration` + `/treatments/:id/administrations` routes + `RecordAdministrationModal` UI + rollback/concurrency/idempotency/RBAC tests + E2E | `npm test` (`172/172`), `npm run typecheck`, `npm run build`, `phase3c53-verify.mts` (`ALL_E2E_PASSED=3`), `dev.db` preserved |
| **3C.5.4** *(Complete — 3C.5.4A–D)* | **3C.5.4A** audit, **3C.5.4B** backend (`20261213122514_add_withdrawal_restriction_fields`), **3C.5.4C** frontend (`WithdrawalsTab.tsx`), and **3C.5.4D** integration QA & audit gap closure (`docs/PHASE_3C_5_4_D_INTEGRATION_QA_REPORT.md`) complete | `npm test` (`178/178`), `npm run typecheck`, `npm run build`, `phase3c54c-verify.mts` (`ALL_E2E_PASSED=5`), `dev.db` preserved |
| **3C.5.5** | Frontend `TreatmentsTab`, modals (`CreateTreatmentModal`, `TreatmentDetailModal`, `RecordAdministrationModal`, `WithdrawalModal`), `/health` overview & `TodayPage` integration | `npm run typecheck`, `npm run build`, client tests |
| **3C.5.6** | Full integration, security/RBAC (6 roles), stock-integrity reconciliation, and Playwright browser E2E (`1440`, `1024`, `768`, `390`, `360`) against isolated DB | `npm test`, `npm run typecheck`, `npm run build`, E2E exit code `0`, `dev.db` preserved |

---

## 9. Migration & Database Backup Strategy

1. Before applying the Stage 3C.5.2 migration, create a timestamped backup of `server/prisma/dev.db` in `scratch/` and record its file size and SHA-256 checksum.
2. Apply an additive-only Prisma migration (`prisma migrate dev --name add_treatment_admin_and_withdrawal_fields`) using default values (`restrictionType @default("EGG")`) so existing rows and `dev.db` data are 100% preserved.
3. Never reset or seed over `server/prisma/dev.db`.

---

## 10. Risks & Mitigations Summary

- **Transaction/lock contention in SQLite:** Mitigated with `runWithLockRetry` around `prisma.$transaction`.
- **Unit mismatch on administration:** Mitigated by reusing `toMedicationBaseUnits` and filtering compatible units in the UI per `medication.baseUnit`.
- **Unintended stock mutation on failed validation:** Mitigated by running all flock/treatment/bird-count/expiry validations *before* or *inside* the single atomic transaction so any error aborts all writes.
