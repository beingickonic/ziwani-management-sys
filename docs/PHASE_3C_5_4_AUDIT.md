# Phase 3C.5.4A — Audit & Design: Veterinary-Approved Egg & Meat Withdrawal Restrictions

- **Stage:** Phase 3C.5.4A (Discovery & Design ONLY — No application code, schema, migrations, or database changes made)
- **Baseline:** `main` @ `8115112` (Phase 3C.5.3 formally accepted & remediated; `173/173` tests, `8` migrations)

---

## 1. Files Inspected

- `server/prisma/schema.prisma` (`WithdrawalRestriction`, `Treatment`, `TreatmentAdministration`, `Medication`, `MedicationBatch`, `MedicationStockMovement`, `VaccinationRecord`, `Flock`, `User`)
- `shared/src/healthUnits.ts` (`calculateWithdrawalEndDate`, `isDateWithdrawalRestricted`) & `shared/src/healthUnits.test.ts`
- `shared/src/constants.ts`, `shared/src/types.ts`, `shared/src/validators.ts` (`createWithdrawalRestrictionSchema`)
- `server/src/services/treatment.service.ts`, `server/src/services/medication.service.ts`, `server/src/services/eggs.service.ts`, `server/src/services/audit.service.ts`
- `server/src/routes/index.ts`, `server/src/routes/poultryHealth.routes.ts`
- `docs/PHASE_3C_5_AUDIT.md`, `docs/PHASE_3C_5_IMPLEMENTATION_PLAN.md`, `docs/PHASE_3C_5_3_COMPLETION_REPORT.md`, `docs/PHASE_3C_5_3_FINAL_ACCEPTANCE_AUDIT.md`, `DEVELOPMENT_STATUS.md`

---

## 2. Existing Schema Assessment (`WithdrawalRestriction`)

`WithdrawalRestriction` (`server/prisma/schema.prisma:646-681`) was introduced in Phase 3C.1 and is currently unused.

### Identified Gaps
1. **Conflated Egg & Meat Status:** A single row currently holds both `eggWithdrawalDays`/`eggRestrictionEndDate` and `meatWithdrawalDays`/`meatRestrictionEndDate` under one `status` (`ACTIVE | CLEARED | SUPERSEDED`). This violates **Business Rule #1** (*Egg and meat withdrawal restrictions must be separate records*): if egg withdrawal ends on Day 5 and meat withdrawal ends on Day 14, one shared `status` cannot independently clear or amend egg without affecting meat.
2. **Missing Administration Link:** There is no `administrationId` FK linking a restriction to the specific `TreatmentAdministration` whose `eventDate` triggered it (**Rule #4**).
3. **Missing Manual Clearance Evidence Fields:** `status` supports `'CLEARED'`, but there are no `clearedAt`, `clearedById`, `clearanceReason`, or `clearanceEvidenceSource` fields to enforce **Rule #13** (*Any manual clearance must require authorized veterinary evidence and an explanation*).

---

## 3. Proposed Data Model & Relationships (Additive Migration in 3C.5.4B)

Keep existing columns on `WithdrawalRestriction` for backward compatibility and add:
- `restrictionType String @default("EGG")` — `'EGG' | 'MEAT'` (`WITHDRAWAL_RESTRICTION_TYPES`)
- `administrationId Int?` — optional FK to `TreatmentAdministration` (`withdrawalRestrictions WithdrawalRestriction[]` inverse on `TreatmentAdministration`)
- `clearedAt DateTime?`
- `clearedById Int?` — FK to `User` (`@relation("WithdrawalClearedBy", ...)`)
- `clearanceReason String?`
- `clearanceEvidenceSource String?`
- **Indexes:**
  - Existing: `@@index([flockId, status])`, `@@index([eggRestrictionEndDate])`, `@@index([meatRestrictionEndDate])`
  - New: `@@index([flockId, restrictionType, status])`, `@@index([administrationId])`

### Product-Separation Rule
- Each `WithdrawalRestriction` row represents **strictly one** product category: either `'EGG'` or `'MEAT'`.
- For an `'EGG'` row: `eggWithdrawalDays > 0`, `eggRestrictionEndDate = calculateWithdrawalEndDate(lastAdministrationDate, eggWithdrawalDays)`, `meatWithdrawalDays = 0`, `meatRestrictionEndDate = null`.
- For a `'MEAT'` row: `meatWithdrawalDays > 0`, `meatRestrictionEndDate = calculateWithdrawalEndDate(lastAdministrationDate, meatWithdrawalDays)`, `eggWithdrawalDays = 0`, `eggRestrictionEndDate = null`.
- When a user records both egg and meat withdrawal periods from a single veterinary prescription, the service atomically creates **two separate `WithdrawalRestriction` rows** (`EGG` and `MEAT`) inside one `prisma.$transaction`.

---

## 4. Withdrawal Date Calculation Rules & Edge Cases

Reuse `calculateWithdrawalEndDate(lastAdministrationDate, withdrawalDays)` and `isDateWithdrawalRestricted(checkDate, inclusiveEndDate)` from `shared/src/healthUnits.ts` (strictly `YYYY-MM-DD` UTC):
- **Inclusive boundary:** `endDate = addDays(lastAdministrationDate, withdrawalDays)`. A flock is restricted on any date `D <= endDate` and eligible starting `D > endDate`.
- **Zero-day withdrawal (`withdrawalDays === 0`):** `calculateWithdrawalEndDate` returns `null`. No `ACTIVE` restriction row is created for a product with `0` withdrawal days.
- **Administration reference date:** When `administrationId` is provided, `lastAdministrationDate` defaults to (and must not precede) `administration.eventDate`, and `treatmentId`, `flockId`, and `medicationId` must match the administration's treatment.
- **Multiple & overlapping restrictions:**
  - Two administrations of the same medication or different medications create independent `WithdrawalRestriction` rows.
  - Expiry (`D > endDate`) or manual clearance of one restriction never clears any other `ACTIVE` restriction.
  - A flock is considered **restricted** for `EGG` (or `MEAT`) on date `D` if **at least one** `WithdrawalRestriction` for `(flockId, restrictionType, status: 'ACTIVE')` satisfies `isDateWithdrawalRestricted(D, endDate) === true`.
- **Completed/discontinued treatments & closed flocks:**
  - Completing or discontinuing a treatment does NOT clear active withdrawal restrictions.
  - New restrictions require an existing flock (normally `ACTIVE`; historical restrictions on `COMPLETED`/`CULLED`/`ARCHIVED` flocks remain readable and preserved).

---

## 5. Restriction Lifecycle & Veterinary Evidence

- **Statuses:** `ACTIVE`, `CLEARED`, `SUPERSEDED`.
- **Creation:** Requires `instructionSource` (min 3 chars), `vetInstructions` (min 3 chars), `lastAdministrationDate` (`YYYY-MM-DD`), `withdrawalDays` (`1..365`), and `responsibleUserId` (optional in API, defaulting to `actorId`). Never invents withdrawal durations.
- **Amendment (`POST /withdrawals/:id/amend`):**
  - Only `ACTIVE` restrictions can be amended.
  - Inside `prisma.$transaction`: marks the prior row `SUPERSEDED` and creates a new `ACTIVE` row of the **same `restrictionType`** with `supersedesRestrictionId: prior.id`, `amendmentReason` (required, min 3 chars), updated `lastAdministrationDate`/`withdrawalDays`/`instructionSource`/`vetInstructions`, and recomputed end date.
  - Prior record is preserved intact (no deletion or overwriting).
- **Manual Clearance (`PATCH /withdrawals/:id/clear`):**
  - Only `ACTIVE` restrictions can be manually cleared early.
  - Requires `clearanceEvidenceSource` (veterinary authorization/lab/source) and `clearanceReason` (min 3 chars); sets `status = 'CLEARED'`, `clearedAt`, `clearedById`, `clearanceReason`, `clearanceEvidenceSource`.
- **No deletion:** No `DELETE` endpoint; historical restrictions are immutable except controlled `CLEARED` / `SUPERSEDED` transitions.

---

## 6. Sales & Dispatch Integration Discovery

- **Current state (`server/src/routes/index.ts`, `server/src/services/eggs.service.ts`):**
  - No sales, orders, meat harvest, or dispatch modules are implemented yet.
  - `eggs.service.ts` records `EggCollection` (daily farm production accounting). Egg collection must **not** be blocked during withdrawal (eggs laid must still be recorded), though future inventory allocation can tag collections made under active withdrawal.
- **Future Enforcement Contract (to implement when Sales/Orders/Dispatch are built):**
  - Expose `checkFlockWithdrawalEligibility(flockId, restrictionType: 'EGG' | 'MEAT', checkDateIso)` from `withdrawal.service.ts`.
  - Future egg inventory allocation, order fulfillment, dispatch, and meat sales/harvest services MUST call this guard inside their allocation/dispatch transaction and **reject (`409 Conflict`, code `WITHDRAWAL_RESTRICTION_ACTIVE`)** if any `ACTIVE` restriction applies on `checkDateIso`, emitting an `AuditLog` (`WITHDRAWAL_OVERRIDE_BLOCKED`) on blocked attempts.

---

## 7. RBAC Matrix & Audit Requirements

| Capability | ADMIN | MANAGER | WORKER | DISPATCHER / DRIVER / CUSTOMER |
|---|---|---|---|---|
| View withdrawal restrictions & flock eligibility | Allow | Allow | Allow (read-only) | Deny (`403`) |
| Create / amend / clear withdrawal restrictions | Allow | Allow | Deny (`403`) | Deny (`403`) |

### Audit Events (`AuditLog`)
- `WITHDRAWAL_CREATED` (creation of `EGG` or `MEAT` restriction)
- `WITHDRAWAL_AMENDED` & `WITHDRAWAL_SUPERSEDED` (amendment linking new restriction to prior `supersedesRestrictionId`)
- `WITHDRAWAL_CLEARED` (manual clearance with `clearanceEvidenceSource` & `clearanceReason`)
- `WITHDRAWAL_OVERRIDE_BLOCKED` (future sales/dispatch enforcement + any attempted invalid state transition)

---

## 8. Unresolved Decisions Requiring Approval

1. **Auto-create from Administration vs. Explicit Creation:** Should `POST /withdrawals` remain an explicit action (linked optionally to `administrationId`), or should `recordTreatmentAdministration` also accept optional `eggWithdrawalDays`/`meatWithdrawalDays`? *(Audit recommendation: keep `POST /withdrawals` explicit in 3C.5.4B with optional `administrationId` linkage so administration and withdrawal remain cleanly decoupled, and optionally add a UI shortcut button "Add withdrawal" from an administration row.)*
2. **Closed/Archived Flocks:** Should creating a brand-new withdrawal restriction be blocked on `COMPLETED`/`CULLED`/`ARCHIVED` flocks, or allowed if documenting a pre-closure treatment? *(Audit recommendation: allow only for `ACTIVE` flocks by default, or allow when linked to an existing `TreatmentAdministration` on that flock.)*

---

## 9. Proposed Implementation Stages & Migration Risks

- **3C.5.4B:** Backup `dev.db`, apply additive migration (`restrictionType`, `administrationId`, clearance fields, indexes), add shared constants/types/validators, implement `withdrawal.service.ts` + `/api/poultry-health/withdrawals` routes + `checkFlockWithdrawalEligibility`, and comprehensive unit/integration tests.
- **3C.5.4C:** Frontend `Withdrawals` sub-workspace under `/health` (separate Egg & Meat sections, Create / Amend / Clear modals, flock eligibility check, `WORKER` read-only).
- **3C.5.4D:** Browser E2E, responsive QA (`1440`, `1024`, `768`, `390`, `360`), and full regression verification.
- **Migration Risk & Rollback:** All new columns are nullable or have safe defaults (`@default("EGG")`), so existing `dev.db` rows and Phase 3C.1 model tests remain 100% intact. Pre-migration backup with SHA-256 checksum will be taken before `prisma migrate dev`.
