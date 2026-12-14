# Phase 3C.5.2 — Targeted Architecture Review: Treatment Lifecycle History vs. `TreatmentAdministration`

- **Branch / Baseline:** `main` @ `8115112` (no Git commits created; Phase 3C.5.3 not started)
- **Trigger:** Conditional acceptance review identifying that `TreatmentAdministration` was being used to store treatment lifecycle events (`STARTED`, `MODIFIED`, `COMPLETED`, `DISCONTINUED`).

---

## 1. Root Cause Confirmed

1. **Inspection of Prisma Models (`server/prisma/schema.prisma`):**
   - `TreatmentAdministration` (lines 616–636) carried a Phase 3C.1 comment `/// STARTED | ADMINISTERED | MODIFIED | COMPLETED | DISCONTINUED`.
   - `AuditLog` (lines 82–99) already records `userId`, `user.fullName`, `action`, `entity`, `entityId`, `detail`, and `createdAt`.
2. **Inspection of `server/src/services/treatment.service.ts`:**
   - `createTreatment`, `updateTreatment`, and `updateTreatmentStatus` previously wrote `STARTED`, `MODIFIED`, `COMPLETED`, and `DISCONTINUED` rows into `prisma.treatmentAdministration` inside `$transaction`, while `getTreatmentById` and `listTreatmentEvents` queried `prisma.treatmentAdministration`.
   - **Risk:** Conflating treatment plan lifecycle events with `TreatmentAdministration` would mix administrative plan changes with actual medication doses administered to birds in Phase 3C.5.3.

---

## 2. Correction Implemented

1. **Moved Treatment Lifecycle History Exclusively to `AuditLog`:**
   - Removed all `treatmentAdministration` writes and reads from `server/src/services/treatment.service.ts`.
   - `getTreatmentById` and `listTreatmentEvents` now query `prisma.auditLog.findMany({ where: { entity: 'Treatment', entityId: String(id) } })` (returning `TreatmentLifecycleEventItem[]` with `id`, `action`, `detail`, `actorName`, `createdAt`).
   - Updated `shared/src/types.ts` (`TreatmentLifecycleEventItem`, `TreatmentDetail.events`), `client/src/services/poultryHealth.ts`, `client/src/features/health/healthLabels.ts` (`TREATMENT_LIFECYCLE_LABEL`), and `client/src/features/health/TreatmentsTab.tsx`.
   - Updated `schema.prisma` comments on `Treatment.status` (`/// PLANNED | ACTIVE | COMPLETED | DISCONTINUED`) and `TreatmentAdministration.eventType` (`/// ADMINISTERED (actual medication administration to birds only)`); no schema migration was needed.
2. **Verified Medication & Status Rules:**
   - `createTreatment` validates that the medication exists and `isActive === true`, without requiring stock availability (`currentStockUnits > 0` is NOT required) and without deducting stock.
   - `PLANNED`, `ACTIVE`, `COMPLETED`, and `DISCONTINUED` transitions are consistent across `shared/src/constants.ts`, `shared/src/validators.ts`, `treatment.service.ts`, and `TreatmentsTab.tsx`, with `DISCONTINUED` requiring `statusReason` and never treated as `COMPLETED`.
   - `TreatmentAdministration` now receives **zero** records from treatment creation, editing, or status transitions, and will be written exclusively by actual medication administration in Phase 3C.5.3.

---

## 3. Verification Results

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Prisma validation & migrations | `cd server; npx prisma validate; npx prisma migrate status` | 0 | Schema valid; `7 migrations found in prisma/migrations`; `Database schema is up to date!` |
| TypeScript & production build | `npm run typecheck; npm run build` | 0 | Passed across `shared`, `server`, and `client` (`dist/assets/index-C1MJVLQm.js 705.58 kB`) |
| Automated test suite | `npm test` | 0 | **169/169 passed** across 31/31 test files (`shared`: 5 files, 17/17; `server`: 14 files, 102/102; `client`: 12 files, 50/50) |
| Browser E2E & responsive QA | `npx tsx scratch/phase3c52-verify.mts` | 0 | `ALL_E2E_PASSED=5` (responsive at `1440`, `1024`, `768`, `390`, `360` px) |
| Development database preservation | `node -e` (`node:sqlite` read-only vs `scratch/dev.db.pre-3c4-20261213-035718.bak`) | 0 | `User` `4`, `Notification` `3`, `Treatment` `0`, `TreatmentAdministration` `0`, all 15 other farm/health tables `0`; `LoginAttempt` `50` and `AuditLog` `19` unchanged during Phase 3C.5.2 |

In `server/tests/treatments.test.ts`, explicit assertions verify `await prisma.treatmentAdministration.count() === 0` after treatment creation (including zero-stock active medication), editing, `PLANNED -> ACTIVE -> COMPLETED` transitions, and `DISCONTINUED` cancellation, while lifecycle history is served from `AuditLog`.
