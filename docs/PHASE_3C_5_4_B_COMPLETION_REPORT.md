# Phase 3C.5.4B — Completion Report: Withdrawal Restrictions Backend

- **Branch / Baseline:** `main` @ `8115112` (no Git commits created; Phase 3C.5.4C frontend not started)
- **Database Backup:** `scratch/dev.db.pre-3c54b-20261213-152445.bak` (`450,560` bytes, SHA-256: `60181AFE9C0901716DF9BD6710733C99C2227CA1EC43D9FA8E93AD7A196E01DD`)
- **Pre-Migration Row Check:** `WithdrawalRestriction` had `0` rows in `server/prisma/dev.db` (no backfill required).
- **Prisma Migration:** `20261213122514_add_withdrawal_restriction_fields` (`9` migrations total, up to date)

---

## 1. Schema & Migration (`server/prisma/schema.prisma`)

Updated `WithdrawalRestriction` (with `ON DELETE RESTRICT` across all relations and inverse `withdrawalRestrictions` on `TreatmentAdministration` and `withdrawalsCleared` on `User`):
- `restrictionType String` (`EGG` | `MEAT`, no default — never defaults missing type to `EGG`)
- `administrationId Int?` (FK to `TreatmentAdministration`, required on creation in API/service)
- `clearedAt DateTime?`, `clearedById Int?`, `clearanceReason String?`, `clearanceEvidenceSource String?`
- Indexes added: `@@index([flockId, restrictionType, status])` and `@@index([administrationId])`

---

## 2. Shared Constants, Types & Validators

- `shared/src/constants.ts`: Added `WITHDRAWAL_RESTRICTION_TYPES = ['EGG', 'MEAT'] as const` and `WithdrawalRestrictionType`.
- `shared/src/types.ts`: Enriched `WithdrawalRestrictionItem`, added `WithdrawalEligibilityResult` and `WithdrawalListQuery`.
- `shared/src/validators.ts`: Updated `createWithdrawalRestrictionSchema` (requires `flockId`, `treatmentId`, `administrationId`, `medicationId`, `instructionSource`, `vetInstructions`, and explicit `restrictionType`+`withdrawalDays` or `eggWithdrawalDays`/`meatWithdrawalDays`; derives dates from `administration.eventDate`; never accepts client `responsibleUserId`/`createdById`), and added `amendWithdrawalRestrictionSchema`, `clearWithdrawalRestrictionSchema`, `withdrawalListQuerySchema`, `withdrawalEligibilityQuerySchema`.

---

## 3. Backend Service, API Routes & RBAC

Implemented `server/src/services/withdrawal.service.ts` and mounted routes in `server/src/routes/poultryHealth.routes.ts`:

| Method | Path | Allowed Roles | Denied (`403`) | Purpose |
|---|---|---|---|---|
| `GET` | `/api/poultry-health/withdrawals/eligibility` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | Evaluate independent `EGG` or `MEAT` eligibility on `checkDate` |
| `GET` | `/api/poultry-health/withdrawals` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | List & filter restrictions (`flockId`, `restrictionType`, `status`, `activeOnDate`, etc.) |
| `GET` | `/api/poultry-health/withdrawals/:id` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | Get restriction details |
| `POST` | `/api/poultry-health/withdrawals` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Create separate `EGG` / `MEAT` restriction(s) linked to `TreatmentAdministration` |
| `PATCH` | `/api/poultry-health/withdrawals/:id/amend` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Atomically mark prior `SUPERSEDED` and create replacement `ACTIVE` row |
| `POST` | `/api/poultry-health/withdrawals/:id/clear` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Clear `ACTIVE` restriction with veterinary evidence & reason |

- No `DELETE` endpoint exists (`404`). Unauthenticated requests return `401`.
- Uses `calculateWithdrawalEndDate` and `isDateWithdrawalRestricted` from `@ziwani/shared` (inclusive end date, UTC `YYYY-MM-DD`, zero-day creates no active restriction).
- Post-commit `safeAudit` logs `WITHDRAWAL_CREATED`, `WITHDRAWAL_SUPERSEDED`, and `WITHDRAWAL_CLEARED` without misrepresenting committed transactions on audit write failure.

---

## 4. Verification Results

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Prisma validation & migrations | `cd server; npx prisma validate; npx prisma migrate status` | 0 | Schema valid; `9 migrations found in prisma/migrations`; `Database schema is up to date!` |
| TypeScript & production build | `npm run typecheck; npm run build` | 0 | Passed across `shared`, `server`, and `client` (`dist/assets/index-DOVI-igc.js 712.48 kB`) |
| Automated test suite | `npm test` | 0 | **176/176 passed** across 32/32 test files (`shared`: 5 files, 17/17; `server`: 15 files, 109/109 including `3/3` comprehensive suites in `server/tests/withdrawals.test.ts`; `client`: 12 files, 50/50) |
| Development database preservation | `node -e` (`node:sqlite` read-only vs `scratch/dev.db.pre-3c54b-20261213-152445.bak`) | 0 | `User` `4`, `Notification` `3`, `AuditLog` `19`, `LoginAttempt` `50`, and all 19 farm/health tables `0` (exact 0 delta) |

---

## 5. Known Limitations (Scheduled for Later Stages)

- **Frontend UI (`Treatments` / `Withdrawals` tab):** Deferred to **Phase 3C.5.4C**.
- **Browser E2E & responsive QA:** Scheduled for **Phase 3C.5.4D**.
- **Sales / dispatch / inventory allocation enforcement:** Future sales/orders/dispatch modules (not yet implemented) must invoke `checkFlockWithdrawalEligibility` inside their allocation/dispatch transactions.
