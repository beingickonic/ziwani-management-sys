# Ziwani Management — Phase 2F Completion Report

**Phase:** 2F — Flock Population Lifecycle and History  
**Status:** Complete (awaiting Phase 2G approval)  
**Baseline Commit Preserved:** `8115112` (no Phase 2 commits created; `server/prisma/dev.db` preserved; no schema migration required)

---

## 1. Pre-Implementation Audit & Schema Decision

- `FlockEvent.eventType` in `server/prisma/schema.prisma` is stored as `String`, and `FlockEvent` already includes `flockId`, `eventType`, `quantityDelta`, `populationBefore`, `populationAfter`, `fromHouseId`, `toHouseId`, `eventDate`, `reason`, `notes`, `recordedById`, and `createdAt`.
- Therefore, **no database migration was required** to add `ADJUSTMENT` alongside `MORTALITY` and `ADDITION`. Only the `schema.prisma` doc comment and `@ziwani/shared` constants/validators were updated.

---

## 2. Population Lifecycle Rules, APIs & Authorization

### Shared Validation (`shared/src/validators.ts`, `shared/src/constants.ts`)
- `FLOCK_EVENT_TYPES`: `PLACEMENT | HOUSE_TRANSFER | ADDITION | MORTALITY | ADJUSTMENT | CLOSURE`.
- `recordMortalitySchema`: positive integer `quantity`, valid `YYYY-MM-DD` `eventDate`, required `reason` (3–200 chars), optional `notes`.
- `recordAdditionSchema`: positive integer `quantity`, valid `YYYY-MM-DD` `eventDate`, required `reason` (3–200 chars), optional `notes`.
- `recordAdjustmentSchema`: non-zero integer `quantityDelta`, valid `YYYY-MM-DD` `eventDate`, required `reason` (3–200 chars), optional `notes`.

### Service & Transaction Safeguards (`server/src/services/flockService.ts`)
- `recordFlockMortality`, `recordFlockAddition`, and `recordFlockAdjustment` delegate to transactional `applyPopulationChange` inside `prisma.$transaction`:
  - Rejects missing flocks (`404`) and non-`ACTIVE` flocks (`400`).
  - **Negative population guard (mortality / negative adjustment):** Uses atomic conditional `tx.flock.updateMany({ where: { id, status: 'ACTIVE', currentPopulation: { gte: dec } }, data: { currentPopulation: { decrement: dec } } })` so concurrent requests cannot overdraw a flock.
  - **House status & capacity guard (addition / positive adjustment):** Requires assigned house to be `ACTIVE`, checks available capacity before incrementing, and re-verifies `getHouseOccupancyMap([houseId], tx)` after incrementing inside the transaction so concurrent additions exceeding capacity roll back cleanly.
  - Inserts an immutable `FlockEvent` with `quantityDelta`, `populationBefore`, `populationAfter`, `eventDate`, `reason`, `notes`, and `recordedById`.
  - Records `FLOCK_MORTALITY_RECORDED`, `FLOCK_ADDITION_RECORDED`, or `FLOCK_POPULATION_ADJUSTED` in `AuditLog`.

### API Routes (`server/src/routes/flocks.routes.ts`)
- `POST /api/flocks/:id/mortality` (`ADMIN`, `MANAGER`)
- `POST /api/flocks/:id/additions` (`ADMIN`, `MANAGER`)
- `POST /api/flocks/:id/adjustments` (`ADMIN`, `MANAGER`)
- `WORKER` remains read-only (`403` on mutations); `DISPATCHER`, `DRIVER`, and `CUSTOMER` receive `403`.
- No generic `FlockEvent` create, update, or delete endpoints are exposed.

### Frontend Integration
- `client/src/services/flocks.ts`: Added `recordMortality`, `recordAddition`, `recordAdjustment`.
- `client/src/features/flocks/PopulationActionModal.tsx`: Reusable confirmation modal for mortality, addition, and controlled population adjustment.
- `client/src/pages/FlockDetailPage.tsx`: Added `Record mortality`, `Record addition`, and `Adjust population` actions (hidden for `WORKER`, disabled when flock is closed) and `ADJUSTMENT` event display.
- `client/src/components/PageHeader.tsx`: Replaced `shrink-0` with `min-w-0` on the action bar so multi-button headers wrap cleanly at `768px` without horizontal overflow.

---

## 3. Verification Results

- **Automated Tests (`npm test`):** **127/127 passed** (exit code `0`)
  - `@ziwani/shared`: 2 files, **11/11 passed**
  - `@ziwani/server`: 6 files, **76/76 passed** (`flocks.test.ts` 10/10 including rollback, concurrent mortality/addition, boundary validation, house-status/closed-flock guards, and 6-role RBAC)
  - `@ziwani/client`: 9 files, **40/40 passed** (`FlockDetailPage.test.tsx` 6/6)
- **TypeScript (`npm run typecheck`):** Passed with **0 errors** (exit code `0`).
- **Production Build (`npm run build`):** Passed (`vite build` succeeded, exit code `0`).
- **Prisma (`npx prisma validate`, `npx prisma migrate status`):** Schema valid; 2 migrations applied, database up to date (exit code `0`).
- **Browser E2E (`flocks-verify.mts` on isolated `e2e-flocks.db`):** **12/12 checks passed** (exit code `0`), covering mortality, addition, and adjustment flows, before/after event history display, house occupancy synchronization, closed-flock disabling, responsive layouts (`1440px`, `1024px`, `768px`, `390px`, `360px`), `WORKER` read-only UI/`403`, and `CUSTOMER` redirect/`403`.

---

## 4. Known Limitations & Next Phase

- Worker-house assignments and worker mortality recording remain out of scope for Phase 2F.
- Operational House/Flock dashboard integration (`AdminDashboard` live house/flock counts) is deferred to **Phase 2G**.
