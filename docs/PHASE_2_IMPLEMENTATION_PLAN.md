# Ziwani Management — Phase 2 Implementation Plan

**Date:** 2026-12-12  
**Prerequisite:** User review and approval of `docs/PHASE_2_AUDIT.md` and this plan.  
**Scope:** Poultry House Management, Flock Management, Flock Lifecycle & History, and House/Flock Operational Overview.

---

## 1. API Endpoint Plan

### Houses (`/api/houses`)
- `GET /api/houses` — Paginated list, filterable by `status`, `houseType`, `search` (`code`/`name`/`section`), with computed `currentOccupancy` and `activeFlockCount` (`ADMIN`, `MANAGER`, `WORKER`).
- `POST /api/houses` — Register a new house; rejects duplicate `code` (`409`); logs `HOUSE_CREATED` (`ADMIN`, `MANAGER`).
- `GET /api/houses/:id` — House details, active assigned flocks, occupancy %, and recent `FlockEvent` history (`ADMIN`, `MANAGER`, `WORKER`).
- `PATCH /api/houses/:id` — Edit house metadata/capacity; rejects reducing `capacity` below `currentOccupancy` (`400`); logs `HOUSE_UPDATED` (`ADMIN`, `MANAGER`).
- `POST /api/houses/:id/status` — Transition status (`ACTIVE`, `INACTIVE`, `MAINTENANCE`); blocks `INACTIVE` or `MAINTENANCE` if `ACTIVE` flocks are currently assigned (`400`); logs `HOUSE_STATUS_CHANGED` (`ADMIN`, `MANAGER`).

### Flocks (`/api/flocks`)
- `GET /api/flocks` — Paginated list, filterable by `status`, `poultryType`, `houseId`, `search` (`reference`/`name`/`breed`) (`ADMIN`, `MANAGER`, `WORKER`).
- `POST /api/flocks` — Register flock + initial `PLACEMENT` event inside `prisma.$transaction`; validates `houseId` is `ACTIVE` and `houseOccupancy + initialPopulation <= house.capacity`; rejects duplicate `reference` (`409`); logs `FLOCK_CREATED` (`ADMIN`, `MANAGER`).
- `GET /api/flocks/:id` — Flock details, current house, age in days/weeks, and chronological `FlockEvent` history (`ADMIN`, `MANAGER`, `WORKER`).
- `PATCH /api/flocks/:id` — Edit non-population metadata (`name`, `breed`, `purpose`, `sourceName`, `notes`); logs `FLOCK_UPDATED` (`ADMIN`, `MANAGER`).
- `POST /api/flocks/:id/assign-house` — Assign or transfer an `ACTIVE` flock to an `ACTIVE` target house inside `prisma.$transaction`; checks `targetOccupancy + flock.currentPopulation <= targetHouse.capacity`; creates `HOUSE_ASSIGN` or `HOUSE_TRANSFER` event; logs `FLOCK_HOUSE_CHANGED` (`ADMIN`, `MANAGER`).
- `POST /api/flocks/:id/events` — Record `ADDITION` (`ADMIN`, `MANAGER`; checks house capacity) or `MORTALITY` (`ADMIN`, `MANAGER`, `WORKER`; rejects negative resulting population) inside `prisma.$transaction`; updates `Flock.currentPopulation`, creates `FlockEvent`, and logs `FLOCK_POPULATION_CHANGED`.
- `POST /api/flocks/:id/close` — Close an `ACTIVE` flock (`COMPLETED`, `CULLED`, or `ARCHIVED`) inside `prisma.$transaction`; sets `closedAt`, records `CLOSURE` event, frees house occupancy, and logs `FLOCK_CLOSED` (`ADMIN`, `MANAGER`).

### Operational Overview & Admin Dashboard Wiring
- `GET /api/flocks/overview` — Live totals (`totalHouses`, `activeHouses`, `inactiveHouses`, `maintenanceHouses`, `activeFlocks`, `currentBirdPopulation`, `houseOccupancy[]`, `flocksByType[]`, `recentEvents[]`) (`ADMIN`, `MANAGER`, `WORKER`).
- Update `GET /api/dashboard/admin` (`dashboard.service.ts`) to include live `houses` and `flocks` counts while keeping unbuilt `eggs`/`feed`/`health`/`finance`/`orders`/`deliveries` as `null`.

---

## 2. Frontend Page and Component Plan

- **Navigation (`client/src/lib/navigation.ts` & `App.tsx`):**
  - `/flocks` — Operational Overview + Flock Directory (tabs or linked sub-views for Houses & Flocks).
  - `/houses` — House Directory (`DataTable` desktop / stacked cards mobile), `Register house` modal (`ADMIN`/`MANAGER`), status filters, occupancy bars/indicators.
  - `/houses/:id` — House Details page: metadata, occupancy vs. capacity, assigned flocks, edit modal, status change controls, and house event history.
  - `/flocks/new` or `CreateFlockModal` — Flock registration form with house capacity check feedback.
  - `/flocks/:id` — Flock Details & Lifecycle History page: summary stats, house transfer modal, `Record addition` / `Record mortality` modal, `Close flock` modal, and chronological `FlockEvent` ledger.
- **UI Standards:** Approved Ziwani tokens (`#1F4D3A`, `#F6F4EE`, `#E8A317`, `#5E8C61`, `Public Sans`, `tabular-nums`), flat bordered `Panel`s, `StatusDot` labels, loading/empty/error states, responsive from `360px` to `1440px`.

---

## 3. Data Integrity & Security Considerations

- **Transactional Atomicity:** Every operation that changes `Flock.currentPopulation` or `Flock.houseId` runs inside `prisma.$transaction`, updating `Flock` and inserting an immutable `FlockEvent` together (if either fails, both roll back).
- **Capacity & Non-Negative Guards:**
  - `houseOccupancy + delta <= house.capacity` checked on placement, addition, house transfer, and capacity reduction.
  - `populationAfter >= 0` enforced on mortality and transfer-out; `quantity > 0` enforced by Zod.
  - Closed flocks (`COMPLETED`/`CULLED`/`ARCHIVED`) reject further population or house mutations (`400`).
- **Deletion Protection:** No `DELETE` endpoints for houses, flocks, or `FlockEvent`s; historical records are preserved via status transitions (`INACTIVE`, `MAINTENANCE`, `ARCHIVED`).
- **RBAC & Audit:** Server-side `requireAuth` + `requireRole(...)` on every endpoint; all mutations append to `AuditLog`.

---

## 4. Testing Strategy

1. **Server Integration Tests (`server/tests/houses.test.ts`, `server/tests/flocks.test.ts`):**
   - House create/edit, duplicate `code` (`409`), capacity reduction below occupancy (`400`), deactivation blocked while flocks active (`400`), reactivation.
   - Flock create/placement, duplicate `reference` (`409`), capacity overflow rejected (`400`), inactive/maintenance house assignment rejected (`400`).
   - Population `ADDITION` (within & exceeding capacity), `MORTALITY` (valid & exceeding current population -> `400`), `HOUSE_TRANSFER` (valid & over-capacity -> `400`), `CLOSURE` (frees occupancy, blocks subsequent events).
   - Transaction rollback verification (simulated failure leaves `Flock` and `FlockEvent` consistent).
   - RBAC matrix across all 6 roles (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`) and `AuditLog` verification.
2. **Client Unit & Browser E2E Tests:**
   - Component/page tests for house/flock forms, validation, empty/loading/error states.
   - Playwright E2E + responsive checks (`1440px`, `768px`, `390px`, `360px`) and full regression (`npm test`, `npm run typecheck`, `npm run build`).

---

## 5. Subphase Implementation Sequence

| Subphase | Scope | Gate |
|---|---|---|
| **Phase 2A** | Backup `dev.db`, add `House`, `Flock`, `FlockEvent` to `schema.prisma`, run migration, add `@ziwani/shared` schemas/types/constants | **Complete** (`20261212105428_add_houses_flocks`, 90/90 tests, 0 TS errors) |
| **Phase 2B** | House service, routes, audit events, and `houses.test.ts` | **Complete** (`/api/houses`, 97/97 tests, 0 TS errors) |
| **Phase 2C** | House directory, registration/edit modals, house details page | **Complete** (`/houses`, `/houses/:id`, 107/107 tests, 15/15 E2E) |
| **Phase 2D** | **Complete** — Flock service (`server/src/services/flockService.ts`), routes (`server/src/routes/flocks.routes.ts` mounted at `/api/flocks`), transactional placement/transfer/closure, and `server/tests/flocks.test.ts` | Flock tests (7/7) + capacity/rollback + RBAC pass |
| **Phase 2E** | **Complete** — `FlocksPage` (`/flocks`), `FlockDetailPage` (`/flocks/:id`), `flocksService`, create/edit/transfer/close modals, and `HouseDetailPage` flock links | 123/123 tests, `typecheck`, `build`, and 11/11 browser E2E pass |
| **Phase 2F** | **Complete** — Population lifecycle (`MORTALITY`, `ADDITION`, `ADJUSTMENT`), atomic transaction/concurrency guards, `PopulationActionModal` on `FlockDetailPage`, and tests | 127/127 tests, `typecheck`, `build`, and 12/12 E2E pass |
| **Phase 2G** | **Complete** — `GET /api/dashboard/farm-overview`, live `TodayPage` for `ADMIN`/`MANAGER`/`WORKER`, verifiable operational alerts, cross-module lifecycle & RBAC QA | 131/131 tests, `typecheck`, `build`, 9/9 E2E (exit 0), `DEVELOPMENT_STATUS.md` updated |
