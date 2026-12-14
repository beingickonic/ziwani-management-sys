# Ziwani Management — Phase 3C Audit & Design: Poultry Health, Vaccination & Medication Management

**Status:** Audit and design only (no application code, schema changes, migrations, or commits created).  
**Date:** 2026-12-13  
**Branch:** `main` (baseline commit `8115112`, uncommitted Phase 2A–3B work preserved)  
**Database:** `server/prisma/dev.db` (208,896 bytes, 4 migrations up to date)  

---

## 1. Existing Architecture Findings

### 1.1 Monorepo & Stack
- **Workspaces (`package.json`):** `shared`, `server`, `client`.
- **Runtime:** Node.js `v26.15.0` LTS, TypeScript, Prisma ORM + SQLite (`server/prisma/dev.db`, designed for PostgreSQL compatibility—string enums validated via Zod in `@ziwani/shared`).
- **Backend (`server/`):** Express, Zod validation, `requireAuth` + `requireRole(...)` middleware (`server/src/middleware/auth.ts`), `audit()` service (`server/src/services/audit.service.ts`), `createNotifications` / `Notification` model.
- **Frontend (`client/`):** React 19, Vite, Tailwind CSS 3.4 (`Public Sans`, `#1F4D3A` pine, `#F6F4EE` paper, `#E8A317` amber, `#5E8C61` field), React Router, TanStack Query, React Hook Form.

### 1.2 Critical Route Namespace Finding (`/api/health` Collision)
- `server/src/routes/index.ts` already mounts `apiRouter.use('/health', healthRouter)` (`server/src/routes/health.routes.ts`), which serves `GET /api/health` (`{ status: 'ok', database: 'connected' }`) for infrastructure/liveness probes.
- **Design decision:** Phase 3C backend endpoints **must not** overwrite or collide with `/api/health`. All Poultry Health APIs will be mounted under **`/api/poultry-health`** (with `/api/health` preserved untouched for system health checks).
- On the frontend, `client/src/lib/navigation.ts` and `client/src/app/App.tsx` already reserve **`/health`** (`HeartPulse` icon, `roles: ['ADMIN', 'MANAGER', 'WORKER']`) currently pointing to `<PlaceholderPage title="Health" />`. Frontend routes will use `/health` and sub-routes `/health/*`.

### 1.3 Existing Related Modules
- **Houses & Flocks (`House`, `Flock`, `FlockEvent`):** `Flock` tracks `houseId`, `status` (`ACTIVE | COMPLETED | CULLED | ARCHIVED`), `initialPopulation`, `currentPopulation`, and append-only `FlockEvent` (`PLACEMENT | HOUSE_TRANSFER | ADDITION | MORTALITY | ADJUSTMENT | CLOSURE`).
- **Egg Production (`EggCollection`, `EggPackagingUnit`):** Stores daily egg counts per `(flockId, collectionDate)` in individual pieces (`normalEggs`, `smallEggs`, `crackedEggs`, `damagedEggs`, `totalEggs`, `liveBirdsAtCollection`). Currently has no withdrawal/sale-eligibility flag.
- **Feed Management (`FeedType`, `FeedStockMovement`):** Establishes the farm's canonical ledger pattern: integer base units (`grams`), cached stock balance (`currentStockGrams`) + immutable `FeedStockMovement` ledger, `idempotencyKey @unique`, conditional atomic `updateMany` for outbound stock deductions, `reversedMovementId @unique` for single reversals, `runWithLockRetry` for SQLite concurrency, and `reconcileFeedBalances()` for non-mutating drift detection.
- **Dashboard (`dashboard.service.ts`):** `GET /api/dashboard/farm-overview` aggregates houses, flocks, eggs, and feed for `ADMIN`, `MANAGER`, and `WORKER`.

---

## 2. Existing Flock and Mortality Integration

### 2.1 Current Mortality Implementation
In `server/src/services/flockService.ts`:
- `recordFlockMortality(id, input, actorId, ip)` delegates to `applyPopulationChange(...)` inside `prisma.$transaction(...)`.
- It performs an atomic conditional decrement on `Flock`:
  `tx.flock.updateMany({ where: { id: flock.id, status: 'ACTIVE', currentPopulation: { gte: dec } }, data: { currentPopulation: { decrement: dec } } })`.
- It creates an append-only `FlockEvent` row (`eventType: 'MORTALITY'`, `quantityDelta: -dec`, `populationBefore`, `populationAfter`, `eventDate`, `reason`, `notes`, `recordedById`).
- It writes an `AuditLog` entry (`FLOCK_MORTALITY_RECORDED`).

### 2.2 Anti-Double-Counting Architecture
To guarantee deceased birds are **never** counted twice:
1. **Health observations do not mutate `Flock.currentPopulation`:** Recording a `HealthIncident` or `HealthObservation` is diagnostic/observational only.
2. **Shared transactional mortality helper:** Extract the inner `tx` logic of `applyPopulationChange` into a reusable `applyPopulationChangeTx(tx, params)` helper in `flockService.ts`.
3. **Linked mortality path:**
   - When an authorised user (`ADMIN` or `MANAGER`) records deaths *within* a health incident or observation, the health service executes inside a single `prisma.$transaction`, calls `applyPopulationChangeTx(tx, { eventType: 'MORTALITY', ... })`, and links the resulting `FlockEvent.id` via `HealthObservation.flockEventId` (`@unique`) or `HealthIncidentMortalityLink` (`flockEventId @unique`).
   - If the user already recorded the mortality on `/flocks/:id`, they can optionally link an existing `MORTALITY` `FlockEvent` (validated to belong to the same `flockId` and not already linked to another observation) instead of creating a new `FlockEvent`, OR record `deceasedCount = 0` on the observation.
4. **Reconciliation rule:** Total farm mortality always comes from `FlockEvent` (`eventType = 'MORTALITY'`). Health incident reports show linked mortality events without summing unlinked observation counts on top of `FlockEvent`.

---

## 3. Proposed Database Models

All models use SQLite/PostgreSQL-compatible types (integer IDs, string enums validated by Zod in `@ziwani/shared`, `DateTime`, `Int`, `Boolean`, `String`).

### 3.1 Health Monitoring & Veterinary Consultations
1. **`HealthIncident`**
   - `id`, `reference` (`String @unique`, e.g. `INC-YYYYMMDD-NNN` or user/generated ref), `flockId`, `houseId` (snapshot at incident start), `incidentDate` (`DateTime`), `title` (`String`), `observedSymptoms` (`String` — comma/JSON or text), `suspectedCondition` (`String?`), `confirmedDiagnosis` (`String?` — strictly separate from observed symptoms & suspected condition), `severity` (`LOW | MODERATE | HIGH | CRITICAL`), `status` (`OPEN | MONITORING | RESOLVED | CLOSED`), `affectedCount` (`Int?`), `followUpDate` (`DateTime?`), `followUpStatus` (`PENDING | SCHEDULED | COMPLETED | NOT_REQUIRED`), `resolutionNotes` (`String?`), `resolvedAt` (`DateTime?`), `recordedById`, `updatedById?`, `createdAt`, `updatedAt`.
   - Indexes: `[flockId, status]`, `[houseId, incidentDate]`, `[severity, status]`, `[followUpDate]`.

2. **`HealthObservation`** (append-only chronological observations under an incident, or standalone follow-up log)
   - `id`, `incidentId`, `observationDate` (`DateTime`), `observedSymptoms` (`String`), `flockCondition` (`String`), `severity` (`LOW | MODERATE | HIGH | CRITICAL`), `affectedCount` (`Int?`), `deceasedCount` (`Int @default(0)`), `flockEventId` (`Int? @unique` — links to `FlockEvent` if mortality was recorded), `notes` (`String?`), `recordedById`, `createdAt`.
   - Indexes: `[incidentId, observationDate]`.

3. **`VeterinaryConsultation`**
   - `id`, `flockId`, `houseId?`, `incidentId?`, `consultationDate` (`DateTime`), `vetName` (`String`), `vetLicenseOrClinic` (`String?`), `vetContact` (`String?`), `diagnosis` (`String?`), `recommendations` (`String`), `followUpDate` (`DateTime?`), `notes` (`String?`), `recordedById`, `createdAt`, `updatedAt`.
   - Indexes: `[flockId, consultationDate]`, `[incidentId]`.

### 3.2 Vaccination Management
4. **`Vaccine`** (Vaccination catalogue)
   - `id`, `code` (`String @unique`), `name` (`String`), `description` (`String?`), `targetPoultryType` (`LAYER | BROILER | KIENYEJI | OTHER | ALL`), `diseasePrevented` (`String`), `administrationMethod` (`DRINKING_WATER | EYE_DROP | SPRAY | INJECTION_SC | INJECTION_IM | WING_WEB | OTHER`), `manufacturer` (`String?`), `isActive` (`Boolean @default(true)`), `createdById?`, `createdAt`, `updatedAt`.
   - Indexes: `[isActive, targetPoultryType]`.

5. **`VaccinationSchedule`**
   - `id`, `flockId`, `vaccineId`, `scheduledDate` (`DateTime`), `recommendedAgeDays` (`Int?`), `recommendedStage` (`String?`), `assignedToId` (`Int?` -> `User`), `status` (`SCHEDULED | COMPLETED | MISSED | POSTPONED | CANCELLED`), `postponedToDate` (`DateTime?`), `statusReason` (`String?`), `notes` (`String?`), `createdById`, `updatedById?`, `createdAt`, `updatedAt`.
   - Indexes: `[flockId, scheduledDate]`, `[status, scheduledDate]`, `[vaccineId]`.

6. **`VaccinationRecord`** (immutable administration record; corrections via superseding/reversal or audit-logged admin note—no silent delete)
   - `id`, `scheduleId` (`Int? @unique` — optional link if fulfilling a schedule), `flockId`, `houseId` (snapshot), `vaccineId`, `administeredDate` (`DateTime`), `birdsCovered` (`Int`), `birdsMissed` (`Int @default(0)`), `administrationMethod` (`String`), `batchNumber` (`String`), `expiryDate` (`DateTime`), `administeredById` (`Int` -> `User`), `veterinaryProfessional` (`String?`), `notes` (`String?`), `createdAt`.
   - Indexes: `[flockId, administeredDate]`, `[vaccineId, administeredDate]`.

### 3.3 Medication Catalogue & Inventory Architecture
7. **`Medication`** (Medication catalogue + cached stock summary)
   - `id`, `code` (`String @unique`), `name` (`String`), `activeIngredient` (`String`), `productType` (`ANTIBIOTIC | ANTICOCCIDIAL | VITAMIN_SUPPLEMENT | DEWORMER | DISINFECTANT | ANALGESIC | OTHER`), `manufacturer` (`String?`), `formulation` (`LIQUID | POWDER | TABLET | INJECTABLE | TOPICAL | OTHER`), `baseUnit` (`ML | MG | G | TABLET | DOSE` — canonical integer unit, e.g., `ML` or `MG` so no floating-point drift), `lowStockThresholdUnits` (`Int?`), `currentStockUnits` (`Int @default(0)` — cached balance, reconciled against ledger), `description` (`String?`), `isActive` (`Boolean @default(true)`), `createdById?`, `createdAt`, `updatedAt`.
   - Indexes: `[isActive, productType]`.

8. **`MedicationBatch`** (Batch/expiry tracking for FEFO/expiry enforcement and Phase 3E Procurement compatibility)
   - `id`, `medicationId`, `batchNumber` (`String`), `expiryDate` (`DateTime`), `initialQuantityUnits` (`Int`), `currentQuantityUnits` (`Int`), `supplierRef` (`String?`), `receivedDate` (`DateTime`), `isActive` (`Boolean @default(true)`), `createdById`, `createdAt`, `updatedAt`.
   - Unique: `@@unique([medicationId, batchNumber])`.
   - Indexes: `[medicationId, expiryDate]`, `[expiryDate]`.

9. **`MedicationStockMovement`** (Append-only stock ledger, mirroring `FeedStockMovement`)
   - `id`, `medicationId`, `batchId` (`Int?`), `movementType` (`STOCK_RECEIVED | TREATMENT_ISSUED | STOCK_ADJUSTMENT | STOCK_EXPIRED_WRITE_OFF | STOCK_REVERSAL`), `quantityDeltaUnits` (`Int`), `balanceBeforeUnits` (`Int`), `balanceAfterUnits` (`Int`), `movementDate` (`DateTime`), `treatmentId` (`Int?`), `referenceNo` (`String?`), `idempotencyKey` (`String? @unique`), `reason` (`String?`), `notes` (`String?`), `reversedMovementId` (`Int? @unique`), `recordedById`, `createdAt`.
   - Indexes: `[medicationId, movementDate]`, `[batchId, movementDate]`, `[treatmentId]`.

### 3.4 Treatment & Withdrawal Management
10. **`Treatment`**
    - `id`, `reference` (`String @unique`), `flockId`, `houseId` (snapshot), `incidentId` (`Int?`), `consultationId` (`Int?`), `medicationId`, `reason` (`String`), `vetDiagnosisOrGuidance` (`String?`), `prescribingVet` (`String?`), `startDate` (`DateTime`), `endDate` (`DateTime?`), `dosageInstructions` (`String`), `administrationMethod` (`String`), `frequency` (`String`), `responsibleUserId` (`Int` -> `User`), `status` (`ACTIVE | COMPLETED | DISCONTINUED`), `statusReason` (`String?`), `notes` (`String?`), `recordedById`, `createdAt`, `updatedAt`.
    - Indexes: `[flockId, status]`, `[medicationId, startDate]`, `[incidentId]`.

11. **`TreatmentEvent`** (Chronological, append-only treatment lifecycle & administration log)
    - `id`, `treatmentId`, `eventType` (`STARTED | ADMINISTERED | MODIFIED | COMPLETED | DISCONTINUED`), `eventDate` (`DateTime`), `quantityIssuedUnits` (`Int?`), `batchId` (`Int?`), `stockMovementId` (`Int? @unique`), `detail` (`String`), `notes` (`String?`), `recordedById`, `createdAt`.
    - Indexes: `[treatmentId, eventDate]`.

12. **`WithdrawalRestriction`**
    - `id`, `treatmentId` (`Int @unique` or many-to-one if extended, 1:1 per treatment with explicit start/end), `medicationId`, `flockId`, `startDate` (`DateTime`), `treatmentEndDate` (`DateTime`), `eggWithdrawalDays` (`Int @default(0)`), `meatWithdrawalDays` (`Int @default(0)`), `eggRestrictionEndDate` (`DateTime?`), `meatRestrictionEndDate` (`DateTime?`), `vetInstructions` (`String`), `responsibleUserId` (`Int` -> `User`), `status` (`ACTIVE | CLEARED | SUPERSEDED`), `clearedEarlyReason` (`String?`), `notes` (`String?`), `recordedById`, `createdAt`, `updatedAt`.
    - Indexes: `[flockId, status]`, `[eggRestrictionEndDate]`, `[meatRestrictionEndDate]`.

### 3.5 Deletion Restrictions & SQLite/PostgreSQL Compatibility
- No `ON DELETE CASCADE` on historical/ledger tables (`HealthIncident`, `HealthObservation`, `VaccinationRecord`, `MedicationStockMovement`, `Treatment`, `TreatmentEvent`, `WithdrawalRestriction`). Deletions are restricted by foreign keys and not exposed via API; deactivation (`isActive = false`) or status transitions (`CANCELLED`, `DISCONTINUED`, `CLOSED`) are used instead.
- No SQLite-only syntax; all enums are `String` validated in `@ziwani/shared`.

---

## 4. Health Observation Workflows

1. **Severity Classification Definitions:**
   - `LOW`: Mild, isolated signs (e.g., slight feed/water dip, minor sneezing in a few birds) with no mortality spike; routine monitoring.
   - `MODERATE`: Noticeable behavioural or physical symptoms affecting a subset of the flock; requires scheduled follow-up and possible veterinary review.
   - `HIGH`: Widespread symptoms, significant drop in production, or elevated mortality; urgent veterinary consultation required.
   - `CRITICAL`: Severe outbreak indicators, rapid mortality escalation, or suspected notifiable disease; immediate isolation/veterinary escalation required.
2. **Diagnostic Separation:**
   - UI and API explicitly separate `observedSymptoms` (factual signs), `suspectedCondition` (staff note, clearly labelled non-diagnostic), and `confirmedDiagnosis` (entered only from a veterinary consultation/confirmation).
   - System never auto-diagnoses or auto-prescribes.
3. **Observation -> Mortality Flow:**
   - User opens a `HealthIncident` and logs a `HealthObservation`.
   - If `deceasedCount > 0`, `ADMIN` or `MANAGER` chooses either: (a) record new mortality atomically via `applyPopulationChangeTx` (creating a `MORTALITY` `FlockEvent` linked to `flockEventId`), or (b) link an unlinked `MORTALITY` `FlockEvent` from that flock.
   - `WORKER` (if permitted to log observations) cannot mutate `Flock.currentPopulation` (`deceasedCount` is recorded as `0` or flagged for `MANAGER`/`ADMIN` mortality verification).

---

## 5. Vaccination Workflows

1. **Catalogue:** `ADMIN`/`MANAGER` registers vaccines (`Vaccine`) with target poultry type, disease prevented, and administration method. No hardcoded schedules or doses.
2. **Scheduling:** `ADMIN`/`MANAGER` creates `VaccinationSchedule` for an `ACTIVE` flock with a farm-approved veterinary date/stage and assigned responsible user.
3. **Execution:** Recording a `VaccinationRecord` (optionally linked to `scheduleId`) runs inside `$transaction`: validates `flock.status === 'ACTIVE'`, `birdsCovered + birdsMissed <= flock.currentPopulation` (or warns/validates positive `birdsCovered`), `expiryDate >= administeredDate` (blocks expired vaccine administration), creates `VaccinationRecord`, and transitions linked `VaccinationSchedule.status` to `COMPLETED`.
4. **Exceptions & Overdue Reminders:** Schedules past `scheduledDate` still in `SCHEDULED` status surface as **Overdue** in queries and the Today dashboard (computed dynamically from `scheduledDate < todayUtcStart` and `status = 'SCHEDULED'`, no cron mutation required). Schedules can be `POSTPONED` (with `postponedToDate` + `statusReason`), `MISSED`, or `CANCELLED`.

---

## 6. Medication and Inventory Workflows

1. **Scope Placement Decision:**
   - **Recommendation:** Include Medication Catalogue and Medication Inventory (`Medication`, `MedicationBatch`, `MedicationStockMovement`) **inside Phase 3C** as sub-stage **3C.3** (before Treatment Management **3C.4**), because treatments must deduct from verified, non-expired batches atomically. Exclude supplier purchasing, POs, invoices, and payments (deferred to **Phase 3E Procurement**).
2. **Integer Base Units:** All quantities are stored as positive/delta integers in `Medication.baseUnit` (`ML`, `MG`, `G`, `TABLET`, `DOSE`)—zero floating-point arithmetic.
3. **Batch & Expiry Enforcement:**
   - `STOCK_RECEIVED` creates or increments a `MedicationBatch` (requiring `batchNumber`, `expiryDate`, `quantityUnits > 0`) and increments `Medication.currentStockUnits`, writing a `MedicationStockMovement` with `idempotencyKey @unique`.
   - `TREATMENT_ISSUED` requires a `batchId` where `batch.expiryDate >= movementDate` (blocks issuing expired medication) and executes atomic conditional decrements on both `MedicationBatch.currentQuantityUnits >= qty` and `Medication.currentStockUnits >= qty`.
   - `STOCK_EXPIRED_WRITE_OFF` writes off expired batch stock to zero/reduced quantity with mandatory `reason`.
   - `STOCK_REVERSAL` reverses a single prior movement (`reversedMovementId @unique`), matching Phase 3B's reversal pattern.
   - `reconcileMedicationBalances()` verifies `SUM(quantityDeltaUnits) === currentStockUnits` without silent repair.

---

## 7. Treatment and Administration Workflows

1. **Creation (`STARTED`):** `ADMIN`/`MANAGER` creates a `Treatment` for an `ACTIVE` flock, referencing an active `Medication`, veterinary-approved `dosageInstructions`, `administrationMethod`, `frequency`, `startDate`, and optional `incidentId` / `consultationId`. Creates initial `TreatmentEvent` (`STARTED`).
2. **Administration (`ADMINISTERED`):** Recording an administration dose optionally deducts `quantityIssuedUnits` from a non-expired `MedicationBatch` inside the same `$transaction`, creating both `MedicationStockMovement` (`TREATMENT_ISSUED`) and `TreatmentEvent` (`ADMINISTERED`, linked via `stockMovementId`).
3. **Modification / Completion / Discontinuation:**
   - `Treatment` can transition `ACTIVE -> COMPLETED` or `ACTIVE -> DISCONTINUED` (with `statusReason`).
   - Completed/discontinued treatments are **immutable**—no silent edits or deletes. Any post-completion correction must be recorded as an audit-logged administrative note or a superseding record.
   - Every state change appends a `TreatmentEvent` (`MODIFIED`, `COMPLETED`, `DISCONTINUED`).

---

## 8. Withdrawal-Period Logic

1. **No Invented Withdrawal Periods:** `eggWithdrawalDays` and `meatWithdrawalDays` must be explicitly entered as non-negative integers (`>= 0`) along with `vetInstructions` (`String`, required when either withdrawal period > 0).
2. **Date Calculation (UTC Date-Only Convention):**
   - Using the project's `Africa/Nairobi` / UTC date-only convention:
     - `eggRestrictionEndDate = eggWithdrawalDays > 0 ? addDays(treatmentEndDate, eggWithdrawalDays) : null`
     - `meatRestrictionEndDate = meatWithdrawalDays > 0 ? addDays(treatmentEndDate, meatWithdrawalDays) : null`
   - If a treatment is extended (`endDate` updated) or completed early, `WithdrawalRestriction` dates are recalculated inside the same transaction and audit-logged.
3. **Active Restriction Evaluation:**
   - A flock has an active egg withdrawal restriction on date $D$ if there exists a `WithdrawalRestriction` for `flockId` with `status = 'ACTIVE'` and `eggRestrictionEndDate >= D`. Same for meat (`meatRestrictionEndDate >= D`).
4. **Alerts & Immutability:**
   - Active restrictions generate high-visibility warnings on the Flock detail page, Eggs page, Health Overview, and Today dashboard.
   - Historical `WithdrawalRestriction` and `EggCollection` records are never deleted or overwritten.

---

## 9. Egg Production and Future Sales Integration

1. **Egg Production (`EggCollection`) Integration:**
   - When `recordEggCollection` (`eggs.service.ts`) saves eggs for `(flockId, collectionDate)`, it should query active `WithdrawalRestriction` rows for `flockId` where `eggRestrictionEndDate >= collectionDate`.
   - **Recommended minimal schema extension (in Phase 3C.5):** Add `isWithdrawalRestricted Boolean @default(false)` and `withdrawalRestrictionId Int?` (or a join/snapshot) on `EggCollection` so historical collections preserve whether eggs collected that day fell under a withdrawal period, even after the restriction later expires.
   - **Collection behaviour:** Recording egg collection is **not blocked** (hens still lay during withdrawal and farm records must remain complete), but the UI displays an unmistakable warning banner ("Active egg withdrawal until DD/MM/YYYY — eggs not eligible for sale") and marks the collection as `isWithdrawalRestricted = true`.
2. **Future Sales / Inventory Integration (Phase 4+):**
   - Future Egg Inventory & Orders modules must exclude `EggCollection` quantities where `isWithdrawalRestricted = true` from **sellable egg stock**, ensuring restricted eggs cannot be allocated to customer orders.

---

## 10. API Endpoint Specifications

Mounted at **`/api/poultry-health`** (leaving `/api/health` untouched):

| Domain | Method & Path | Purpose | Allowed Roles |
|---|---|---|---|
| **Overview & Alerts** | `GET /api/poultry-health/summary` | Active incidents, overdue vaccines, low/expired med stock, active withdrawals | `ADMIN`, `MANAGER`, `WORKER` (scoped) |
| **Health Incidents** | `GET /api/poultry-health/incidents` | List/filter incidents (`flockId`, `houseId`, `severity`, `status`, pagination) | `ADMIN`, `MANAGER`, `WORKER` |
| | `GET /api/poultry-health/incidents/:id` | Incident detail + observations + linked consultations/treatments | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/incidents` | Create incident | `ADMIN`, `MANAGER` |
| | `PATCH /api/poultry-health/incidents/:id` | Update incident status/diagnosis/follow-up | `ADMIN`, `MANAGER` |
| | `POST /api/poultry-health/incidents/:id/observations` | Append observation (optional mortality link for `ADMIN`/`MANAGER`) | `ADMIN`, `MANAGER`, `WORKER` (see RBAC §12) |
| **Vet Consultations** | `GET /api/poultry-health/consultations` | List consultations | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/consultations` | Record vet consultation | `ADMIN`, `MANAGER` |
| | `PATCH /api/poultry-health/consultations/:id` | Update consultation notes/follow-up | `ADMIN`, `MANAGER` |
| **Vaccination** | `GET /api/poultry-health/vaccines` | List vaccine catalogue | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/vaccines` | Create vaccine | `ADMIN`, `MANAGER` |
| | `PATCH /api/poultry-health/vaccines/:id` | Update/deactivate vaccine | `ADMIN`, `MANAGER` |
| | `GET /api/poultry-health/vaccination-schedules` | List schedules + overdue filter | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/vaccination-schedules` | Create schedule | `ADMIN`, `MANAGER` |
| | `PATCH /api/poultry-health/vaccination-schedules/:id` | Postpone/miss/cancel schedule | `ADMIN`, `MANAGER` |
| | `GET /api/poultry-health/vaccinations` | List administration records | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/vaccinations` | Record vaccination administration | `ADMIN`, `MANAGER` |
| **Medications & Stock** | `GET /api/poultry-health/medications` | List medication catalogue + stock + low/expired flags | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/medications` | Create medication | `ADMIN`, `MANAGER` |
| | `PATCH /api/poultry-health/medications/:id` | Update/deactivate medication | `ADMIN`, `MANAGER` |
| | `GET /api/poultry-health/medications/:id/batches` | List batches & expiry status | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/medications/receipts` | Receive medication batch stock (idempotent) | `ADMIN`, `MANAGER` |
| | `POST /api/poultry-health/medications/adjustments` | Adjust/write-off expired stock (idempotent) | `ADMIN`, `MANAGER` |
| | `POST /api/poultry-health/medications/movements/:id/reverse` | Reverse movement (idempotent) | `ADMIN`, `MANAGER` |
| | `GET /api/poultry-health/medications/movements` | Stock movement ledger | `ADMIN`, `MANAGER`, `WORKER` |
| **Treatments** | `GET /api/poultry-health/treatments` | List treatments | `ADMIN`, `MANAGER`, `WORKER` |
| | `GET /api/poultry-health/treatments/:id` | Treatment detail + `TreatmentEvent` timeline | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/treatments` | Start treatment (+ optional initial withdrawal) | `ADMIN`, `MANAGER` |
| | `POST /api/poultry-health/treatments/:id/administer` | Log administration (+ optional batch stock deduction) | `ADMIN`, `MANAGER` |
| | `POST /api/poultry-health/treatments/:id/status` | Complete or discontinue treatment | `ADMIN`, `MANAGER` |
| **Withdrawals & Reports** | `GET /api/poultry-health/withdrawals` | List active & historical withdrawal restrictions | `ADMIN`, `MANAGER`, `WORKER` |
| | `POST /api/poultry-health/withdrawals` | Attach/update withdrawal restriction for treatment | `ADMIN`, `MANAGER` |
| | `GET /api/poultry-health/reports` | Aggregated health, vaccination, treatment, mortality-trend reports | `ADMIN`, `MANAGER` |

---

## 11. Validation Rules (`@ziwani/shared`)

- **Enums:** `HEALTH_SEVERITIES`, `HEALTH_INCIDENT_STATUSES`, `FOLLOW_UP_STATUSES`, `VACCINE_ADMIN_METHODS`, `VACCINATION_SCHEDULE_STATUSES`, `MEDICATION_PRODUCT_TYPES`, `MEDICATION_FORMULATIONS`, `MEDICATION_BASE_UNITS`, `MEDICATION_MOVEMENT_TYPES`, `TREATMENT_STATUSES`, `TREATMENT_EVENT_TYPES`, `WITHDRAWAL_STATUSES`.
- **Numeric invariants:**
  - All stock quantities, thresholds, `affectedCount`, `deceasedCount`, `birdsCovered`, `birdsMissed`, `eggWithdrawalDays`, `meatWithdrawalDays` must be finite integers (`>= 0`, or `> 0` for receipts/issues/birdsCovered).
  - `idempotencyKey` required (`min(8).max(128)`) on all medication stock mutations.
- **Date invariants:**
  - Strict `YYYY-MM-DD` validation; `expiryDate >= movementDate` on receipts/vaccinations/treatment issues; `treatmentEndDate >= startDate`.
- **Text invariants:**
  - Non-empty `reason` required for adjustments, reversals, postponements, cancellations, discontinuations, and mortality.
  - `vetInstructions` required whenever `eggWithdrawalDays > 0` or `meatWithdrawalDays > 0`.

---

## 12. RBAC Permissions Matrix

All permissions enforced server-side via `requireAuth` + `requireRole(...)`:

| Capability | ADMIN | MANAGER | WORKER | DISPATCHER | DRIVER | CUSTOMER |
|---|---|---|---|---|---|---|
| View Health Overview / Incidents / Schedules / Treatments / Withdrawals | Allow | Allow | Allow | Deny (403) | Deny (403) | Deny (403) |
| Create / Update Health Incidents | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| Log Follow-up Health Observation (no population mutation) | Allow | Allow | Allow* | Deny (403) | Deny (403) | Deny (403) |
| Log Observation with Mortality (`FlockEvent`) | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| Manage Vet Consultations | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| Manage Vaccines / Schedules / Administer Vaccines | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| Manage Medications / Stock Receipts / Adjustments / Reversals | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| Start / Administer / Complete Treatments & Withdrawals | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |
| View Health Reports (`/api/poultry-health/reports`) | Allow | Allow | Deny (403) | Deny (403) | Deny (403) | Deny (403) |

*\*Note on WORKER:* `WORKER` may append follow-up observations (`observedSymptoms`, `flockCondition`, `severity`, `notes`) on existing open incidents with `recordedById` attribution, **or** remain strictly read-only across all of Phase 3C until house-level worker assignments exist (consistent with Phase 2A/3A/3B). See §19 Unresolved Business Decisions.

---

## 13. Audit and History Requirements

- **Append-only operational tables:** `HealthObservation`, `VaccinationRecord`, `MedicationStockMovement`, `TreatmentEvent`. No `PATCH` or `DELETE` endpoints on these tables.
- **`AuditLog` events:**
  - `HEALTH_INCIDENT_CREATED`, `HEALTH_INCIDENT_UPDATED`, `HEALTH_OBSERVATION_RECORDED`
  - `VET_CONSULTATION_RECORDED`
  - `VACCINE_CREATED`, `VACCINE_UPDATED`, `VACCINATION_SCHEDULE_CREATED`, `VACCINATION_SCHEDULE_UPDATED`, `VACCINATION_RECORDED`
  - `MEDICATION_CREATED`, `MEDICATION_UPDATED`, `MEDICATION_STOCK_RECEIVED`, `MEDICATION_STOCK_ISSUED`, `MEDICATION_STOCK_ADJUSTED`, `MEDICATION_STOCK_REVERSED`
  - `TREATMENT_STARTED`, `TREATMENT_ADMINISTERED`, `TREATMENT_STATUS_CHANGED`
  - `WITHDRAWAL_RECORDED`, `WITHDRAWAL_UPDATED`

---

## 14. Dashboard Integration

Extend `GET /api/dashboard/farm-overview` (`server/src/services/dashboard.service.ts`) and `FarmOperationalSection.tsx` / `TodayPage.tsx` with a live `health` summary block:
- `openIncidentsCount` (and `criticalOrHighIncidentsCount`)
- `overdueVaccinationsCount`
- `activeTreatmentsCount`
- `activeEggWithdrawalsCount` / `activeMeatWithdrawalsCount`
- `lowStockMedicationsCount` / `expiredBatchesWithStockCount`
- Actionable alerts list (e.g., active egg withdrawal on Flock X until date Y; overdue vaccination for Flock Z; expired medication batch with remaining stock).
- **Zero invented figures:** When no incidents/treatments/withdrawals exist, display `0` with clear empty states.

---

## 15. Security and Data Integrity Considerations

1. **CSRF & Auth:** Cookie-based auth + `X-CSRF-Token` enforced on all `POST`/`PATCH` endpoints via `requireAuth`.
2. **Idempotency & Concurrency:** Mandatory `idempotencyKey` on medication stock mutations, `runWithLockRetry` for SQLite `SQLITE_BUSY` / `P2034`, and atomic conditional `updateMany` for batch and medication stock decrements.
3. **Expired Stock Guard:** Server rejects `VaccinationRecord` and `TREATMENT_ISSUED` when `expiryDate < actionDate`.
4. **No Double-Counting Mortality:** `flockEventId @unique` on `HealthObservation` guarantees one-to-one linkage with `FlockEvent`.
5. **Immutable Completed Treatments:** Server rejects edits/administrations on `COMPLETED` or `DISCONTINUED` treatments.

---

## 16. Testing Strategy

- **Shared (`shared/src/*.test.ts`):** Unit tests for withdrawal date calculations, integer medication unit helpers, and Zod boundary validation.
- **Server (`server/tests/poultry-health.test.ts`):**
  - Incident + observation + linked mortality (verifying `Flock.currentPopulation` decrements once and cannot double-count).
  - Vaccination scheduling, completion, postponement, and expired vaccine rejection.
  - Medication batch receipts, expired batch issue rejection, idempotency, concurrent issue race protection, reversal, and `reconcileMedicationBalances()`.
  - Treatment lifecycle immutability after completion/discontinuation.
  - Withdrawal restriction calculation and `EggCollection.isWithdrawalRestricted` flagging.
  - Full 6-role RBAC matrix (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`).
- **Client (`client/src/pages/*.test.tsx`) & Browser E2E:** Component tests for Health pages/modals + Playwright E2E across `1440px`, `1024px`, `768px`, `390px`, `360px`.

---

## 17. Ordered Implementation Stages

1. **Stage 3C.1 — Database Schema, Migration & Shared Validators:** Add all Phase 3C Prisma models, `EggCollection.isWithdrawalRestricted`, backup `dev.db`, run migration, add `@ziwani/shared` constants/types/validators.
2. **Stage 3C.2 — Health Monitoring, Consultations & Mortality Integration:** `healthMonitoring.service.ts`, incident/observation/consultation endpoints, `applyPopulationChangeTx` extraction in `flockService.ts`, and tests.
3. **Stage 3C.3 — Vaccination Management:** `vaccination.service.ts` (catalogue, schedules, overdue queries, administration records) and tests.
4. **Stage 3C.4 — Medication Catalogue & Batch Inventory Ledger:** `medication.service.ts` (catalogue, batches, expiry guard, idempotent receipts/adjustments/reversals, reconciliation) and tests.
5. **Stage 3C.5 — Treatments, Withdrawal Restrictions & Egg Integration:** `treatment.service.ts` (treatments, administrations, stock deduction, withdrawal calculation) + `eggs.service.ts` withdrawal flagging, and tests.
6. **Stage 3C.6 — Frontend UI (`/health` module) & Dashboard Integration:** Health Overview, Incidents, Vaccinations, Medications/Inventory, Treatments, Consultations, Withdrawals, Reports pages/tabs + `TodayPage` integration.
7. **Stage 3C.7 — Full Regression, Security, Responsive & E2E Acceptance.**

---

## 18. Scope Exclusions

- Supplier purchasing, purchase orders, invoices, and payments (Phase 3E Procurement).
- Financial cost-per-dose or treatment accounting (Phase 3F Finance).
- Customer order blocking / sellable egg inventory deduction (Phase 4 Sales/Orders, though `EggCollection.isWithdrawalRestricted` prepares the data).
- Worker-to-house assignments (future phase).
- Automated disease diagnosis or dosage recommendations.

---

## 19. Risks and Unresolved Business Decisions

1. **WORKER Observation Permission:** Should `WORKER` be allowed to submit follow-up `HealthObservation` entries (without mortality/diagnosis/medication), or remain strictly read-only across all of Phase 3C until house-level worker assignments are built (matching Phases 2, 3A, and 3B)?
2. **Egg Withdrawal Scope for Partial-House / Multi-Batch Medications:** Confirm whether withdrawal periods always apply at the **whole-flock** level (recommended, since flocks are managed as units in houses).
3. **UI Navigation Structure for the 10 Planned Views:** Confirm whether `/health` should use a single tabbed workspace (`/health?tab=overview|incidents|vaccinations|medications|treatments|consultations|withdrawals|reports`) to keep the sidebar clean (`Health` item already exists in `navigation.ts`), or dedicated sub-routes (`/health/incidents`, `/health/vaccinations`, etc.) linked from the Health Overview.
4. **Medication Base Units:** Confirm whether `ML`, `MG`, `G`, `TABLET`, `DOSE` cover all Ziwani veterinary products without requiring decimal quantities.
