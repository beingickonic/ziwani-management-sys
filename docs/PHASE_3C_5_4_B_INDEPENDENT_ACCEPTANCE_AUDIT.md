# Phase 3C.5.4B — Independent Acceptance Audit

- **Scope:** Strictly **READ-ONLY** technical and business-logic audit of **Phase 3C.5.4B (Withdrawal Restrictions Backend)**.
- **Branch / Baseline:** `main` @ `8115112` (no application code, schema, migrations, tests, or databases modified).
- **Executive Verdict:** **PASS WITH LIMITATIONS**
  - Core business rules, administration linkage, independent `EGG`/`MEAT` separation, UTC date math, amendment chains, manual clearance, eligibility evaluation, audit isolation, 6-role RBAC, and `dev.db` preservation are all verified **PASS**.
  - One non-blocking PostgreSQL-readiness limitation (absence of a DB-level partial unique index for `(administrationId, restrictionType) WHERE status = 'ACTIVE'`) and three minor test coverage gaps are documented below.

---

## 1. Files & Functions Inspected

- `server/prisma/schema.prisma` (`WithdrawalRestriction`, `TreatmentAdministration`, `Treatment`, `User`)
- `server/prisma/migrations/20261213122514_add_withdrawal_restriction_fields/migration.sql`
- `server/src/services/withdrawal.service.ts` (`createWithdrawalRestrictions`, `listWithdrawals`, `getWithdrawalById`, `amendWithdrawalRestriction`, `clearWithdrawalRestriction`, `checkFlockWithdrawalEligibility`, `safeAudit`)
- `server/src/routes/poultryHealth.routes.ts` (`/withdrawals/eligibility`, `/withdrawals`, `/withdrawals/:id`, `/withdrawals/:id/amend`, `/withdrawals/:id/clear`)
- `server/src/services/treatment.service.ts`, `server/src/services/medication.service.ts`
- `shared/src/constants.ts`, `shared/src/types.ts`, `shared/src/validators.ts`, `shared/src/healthUnits.ts`
- `server/tests/withdrawals.test.ts`, `server/tests/treatments.test.ts`, `server/tests/medications.test.ts`, `server/tests/eggs.test.ts`, `server/tests/helpers.ts`
- `docs/PHASE_3C_5_4_B_COMPLETION_REPORT.md`

---

## 2. Business-Logic Audit Findings (Sections A–G)

| Section | Classification | Verified Findings & Evidence |
|---|---|---|
| **A. Administration linkage** | **PASS** | `createWithdrawalRestrictions` (`withdrawal.service.ts:132-155`) verifies `admin` exists, `admin.eventType === 'ADMINISTERED'`, `admin.treatmentId === input.treatmentId`, `admin.treatment.flockId === input.flockId`, and `admin.treatment.medicationId === input.medicationId`. `startDate` and `lastAdministrationDate` are derived strictly from `admin.eventDate` (`lines 191-192`); unlinked restrictions are rejected (`400`); closed/archived flocks are permitted only when linked to a valid historical administration belonging to that flock. |
| **B. Independent EGG & MEAT restrictions** | **PASS WITH LIMITATIONS** | `restrictionType` has no implicit `EGG` default (`schema.prisma`, `validators.ts`). `EGG` and `MEAT` are stored as separate rows; dual creation runs in one `prisma.$transaction` (`withdrawal.service.ts:130-208`). Duplicate `ACTIVE` `(administrationId, restrictionType)` is blocked by `tx.withdrawalRestriction.findFirst` inside `runWithLockRetry` (`lines 165-176`), which is safe on SQLite (serialized writes) and verified in `withdrawals.test.ts`, **but** there is no DB-level partial unique index (`WHERE status = 'ACTIVE' AND administrationId IS NOT NULL`) for future PostgreSQL `READ COMMITTED` concurrency. |
| **C. Withdrawal date calculations** | **PASS** | Reuses `calculateWithdrawalEndDate` and `isDateWithdrawalRestricted` (`shared/src/healthUnits.ts:62-91`). Strict `YYYY-MM-DD` UTC validation (`assertValidCalendarDate`, `withdrawal.service.ts:27-35`) rejects invalid dates like `2026-02-30`. End date is inclusive (`2024-02-28 + 2 = 2024-03-01` restricted, `2024-03-02` eligible). Zero-day creates no active restriction (`zeroDaySkipped: true`). Negative, fractional, and `>365` durations are rejected (`400`). |
| **D. Amendment & supersession** | **PASS** | `amendWithdrawalRestriction` (`withdrawal.service.ts:296-384`) rejects non-`ACTIVE` rows (`409`), uses conditional `updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'SUPERSEDED' } })` for concurrent amendment safety, and creates a new `ACTIVE` row of the same `restrictionType` linked via `@unique` `supersedesRestrictionId` (preventing cycles/branching). Original row is preserved. |
| **E. Clearance** | **PASS** | `clearWithdrawalRestriction` (`withdrawal.service.ts:386-439`) requires `clearanceReason` & `clearanceEvidenceSource` (min 3 chars), verifies `status === 'ACTIVE'`, uses conditional `updateMany` (`where: { id, status: 'ACTIVE' }`), records `clearedAt` & `clearedById: actorId`, and preserves original dates/duration. |
| **F. Eligibility evaluation** | **PASS** | `checkFlockWithdrawalEligibility` (`withdrawal.service.ts:441-494`) validates `flockId`, `EGG`/`MEAT`, and `checkDateIso`, ignores `SUPERSEDED`/`CLEARED` rows, evaluates all `ACTIVE` rows independently via `isDateWithdrawalRestricted`, treats expired rows as non-blocking without mutating them, and returns structured `blockingRestrictions` + `explanation`. |
| **G. Audit integrity** | **PASS** | `safeAudit` (`withdrawal.service.ts:94-107`) emits `WITHDRAWAL_CREATED`, `WITHDRAWAL_SUPERSEDED`, and `WITHDRAWAL_CLEARED` post-commit with actor, restriction ID, administration/treatment/flock/medication IDs, category, duration, dates, and veterinary source. `try/catch` + `console.error` prevents audit failures from misreporting committed transactions, and rolled-back transactions emit no audit logs. |

---

## 3. Security, RBAC & Cross-Module Regression

- **RBAC (`poultryHealth.routes.ts:512-565`) — PASS:** `ADMIN` and `MANAGER` have full create/read/amend/clear access; `WORKER` is read-only (`GET` `200`, mutations `403`); `DISPATCHER`, `DRIVER`, `CUSTOMER` receive `403`; unauthenticated requests receive `401`; no `DELETE` route exists (`404`); `responsibleUserId`, `recordedById`, and `clearedById` are always derived from `req.auth!.user.id`.
- **Cross-Module Regression — PASS:** Withdrawal operations do not alter `Flock.currentPopulation`, `FlockEvent`, `Medication`, `MedicationBatch`, `TreatmentAdministration`, or block `EggCollection` (`POST /api/eggs/collections` succeeds during active `EGG` withdrawal).

---

## 4. Verification Results (Executed Read-Only)

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Prisma validation & migrations | `cd server; npx prisma validate; npx prisma migrate status` | 0 | Schema valid; `9 migrations found in prisma/migrations`; `Database schema is up to date!` |
| TypeScript & production build | `npm run typecheck; npm run build` | 0 | Passed across `shared`, `server`, and `client` (`dist/assets/index-DOVI-igc.js 712.48 kB`) |
| Full automated test suite | `npm test` | 0 | **176/176 passed** across 32/32 test files (`shared`: 5 files, 17/17; `server`: 15 files, 109/109 including `withdrawals.test.ts` 3/3, `treatments.test.ts` 7/7, `medications.test.ts` 4/4; `client`: 12 files, 50/50) |
| Development database preservation | `node -e` (`node:sqlite` read-only vs `scratch/dev.db.pre-3c54b-20261213-152445.bak`) | 0 | `User` `4`, `Notification` `3`, `AuditLog` `19`, `LoginAttempt` `50`, and all 19 farm/health tables `0` (exact 0 delta) |

---

## 5. Missing Test Coverage & Recommended Tracking

1. **Overlapping same-category eligibility:** `checkFlockWithdrawalEligibility` with two overlapping `ACTIVE` `EGG` (or `MEAT`) restrictions from two different medications (`med1` + `med2`), verifying both appear in `blockingRestrictions` and clearing/expiring one leaves the other blocking.
2. **`activeOnDate` list filtering:** Explicit integration test for `GET /api/poultry-health/withdrawals?activeOnDate=YYYY-MM-DD`.
3. **Full role/endpoint matrix on `POST /withdrawals` and `PATCH /withdrawals/:id/amend`:** Explicitly asserting `403` for `WORKER`, `DISPATCHER`, `DRIVER`, and `CUSTOMER` on those two endpoints (currently `WORKER` is tested on `POST /clear` and `DISPATCHER`/`DRIVER`/`CUSTOMER` on `GET` endpoints).
4. **PostgreSQL partial unique index (non-blocking for SQLite):** Add `CREATE UNIQUE INDEX ... ON "WithdrawalRestriction"("administrationId", "restrictionType") WHERE "status" = 'ACTIVE' AND "administrationId" IS NOT NULL` when migrating to PostgreSQL (or in a future migration).

---

## 6. Recommendation

**Accept Phase 3C.5.4B** (with the tracked non-blocking limitations above) and authorize **Phase 3C.5.4C (Withdrawal Restrictions Frontend)**.
