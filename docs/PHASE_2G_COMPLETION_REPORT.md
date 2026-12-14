# Ziwani Management — Phase 2G Completion Report

**Phase:** 2G — Operational Dashboard, Integration and Full QA  
**Status:** Complete (Phase 2 consolidation finished; awaiting Phase 3A approval)  
**Baseline Commit Preserved:** `8115112` (no Phase 2 commits created; `server/prisma/dev.db` preserved)

---

## 1. Operational Overview API (`GET /api/dashboard/farm-overview`)

- **Endpoint:** `GET /api/dashboard/farm-overview?days=30&nearCapacityPct=85`
- **Authorization:** `ADMIN`, `MANAGER`, `WORKER` (`200`); `DISPATCHER`, `DRIVER`, `CUSTOMER` (`403`); unauthenticated (`401`).
- **Validation (`shared/src/validators.ts`):** `farmOverviewQuerySchema` (`days` integer 1–365 default `30`, `nearCapacityPct` integer 50–99 default `85`).
- **Query Efficiency (`server/src/services/dashboard.service.ts`):** Executes 4 parallel Prisma queries in one `Promise.all` (`house.findMany`, `flock.findMany`, `flockEvent.findMany` for period, `flockEvent.findMany` top 15 recent events) with in-memory aggregation—zero N+1 queries.

### Metrics & Alert Rules
- **House metrics:** `total`, `active`, `inactive`, `maintenance`, `occupiedHouses`, `totalCapacity` (active houses), `occupiedCapacity` (sum of active flock populations), `availableCapacity`.
- **Flock metrics:** `active`, `completed`, `closed`, `activeInitialPopulation`, `currentBirdPopulation`, `byType`, `byHouse`, `activeFlockList`.
- **Population metrics:** Period `mortality`, `additions`, `adjustmentsNet`, `transfers`, and daily `timeline` over the selected `days` window.
- **Verifiable Operational Alerts:**
  - `house-full-<id>` (`warning`): `ACTIVE` house with `currentOccupancy >= capacity`.
  - `house-near-<id>` (`warning`): `ACTIVE` house below capacity with `occupancyPercent >= nearCapacityPct` (default `85%`).
  - `house-inactive-flock-<id>` (`warning`): `INACTIVE` or `MAINTENANCE` house holding active flocks.
  - `house-maint-<id>` (`info`): House in `MAINTENANCE` status.
  - `flock-zero-<id>` (`warning`): `ACTIVE` flock with `currentPopulation === 0`.

---

## 2. Frontend Operational Dashboard (`TodayPage` & `FarmOperationalSection`)

- **`client/src/features/dashboard/FarmOperationalSection.tsx`:** Shared live operational view displaying Farm summary (`Active birds`, `Active flocks`, `Active houses`, `Available capacity`), Operational alerts, House occupancy table, Population activity with selectable period (`7d`, `14d`, `30d`, `90d`), Active flock overview, and Recent farm activity.
- **`client/src/pages/TodayPage.tsx`:**
  - **`ADMIN`:** Displays live Admin stats, role breakdown, live House/Flock KPIs alongside honest `Awaiting` slots for unbuilt Phase 3 modules (Eggs, Orders, Finance), `FarmOperationalSection`, Pending customer approvals, `AuditLogPanel`, and Module status (`Houses & flocks: Live`).
  - **`MANAGER`:** Displays live `Today` operational dashboard with `Manage houses` / `Manage flocks` links (no mock data).
  - **`WORKER`:** Displays live read-only `Today` operational dashboard with `View houses` / `View flocks` links and no admin/mutation controls (no mock data).

---

## 3. Quality Gates & Verification Results

- **`npm test`:** **131/131 passed** (exit code `0`)
  - `@ziwani/shared`: 2 files, **11/11 passed**
  - `@ziwani/server`: 7 files, **79/79 passed** (including `farm-overview.test.ts` 3/3, `flocks.test.ts` 10/10, `houses.test.ts` 7/7, `auth.test.ts` 17/17, `users.test.ts` 21/21, `admin.test.ts` 17/17, `phase2a-models.test.ts` 4/4)
  - `@ziwani/client`: 9 files, **41/41 passed** (including `TodayPage.test.tsx` 3/3, `FlockDetailPage.test.tsx` 6/6, `FlocksPage.test.tsx` 4/4, `HouseDetailPage.test.tsx` 4/4, `HousesPage.test.tsx` 6/6)
- **`npm run typecheck`:** **0 errors** across `shared`, `server`, and `client` (exit code `0`).
- **`npm run build`:** **Passed** (`vite build` succeeded, exit code `0`).
- **Prisma (`npx prisma validate`, `npx prisma migrate status`):** Schema valid; 2 migrations applied, database up to date (exit code `0`).
- **Browser E2E & Responsive QA (`phase2g-verify.mts` on isolated `e2e-phase2g.db`):** **9/9 checks passed** (exit code `0`):
  - Full lifecycle (create house/flock -> mortality -> addition -> adjustment -> live dashboard KPIs & 96% capacity alert).
  - Verified `ADMIN`, `MANAGER` (including period selector), and `WORKER` (read-only) dashboards, plus `CUSTOMER` redirect and `403` on `/api/dashboard/farm-overview`.
  - Verified zero horizontal overflow (`scrollWidth <= innerWidth`) at `1440px`, `1024px`, `768px`, `390px`, and `360px`.

### Screenshot Evidence (`docs/qa/phase-2g/`)
- `admin-dashboard-1440.png` — Admin operational dashboard at 1440px.
- `manager-dashboard-1440.png` — Manager operational dashboard at 1440px (7-day period).
- `worker-dashboard-1440.png` — Worker read-only operational dashboard at 1440px.
- `houses-overview-1440.png` — Houses directory at 1440px showing 96% occupancy.
- `flocks-directory-1440.png` — Flocks directory at 1440px.
- `flock-detail-1440.png` — Flock detail page at 1440px with mortality, addition, and adjustment history.
- `mobile-dashboard-390.png` & `mobile-dashboard-360.png` — Mobile operational dashboard at 390px and 360px.

---

## 4. Known Limitations & Next Phase

- Eggs, Feed, Health, Sales, Procurement, Finance, and Worker-house assignments are intentionally unbuilt and marked as `Awaiting` on the Admin dashboard.
- Ready to begin **Phase 3A (Egg production and collection)** upon approval.
