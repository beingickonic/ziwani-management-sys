# Ziwani Management — Phase 2B Completion Report

**Date:** 2026-12-12  
**Scope:** Phase 2B — House Management APIs and Services (backend only; no frontend pages or Flock APIs yet).  
**Git Baseline:** `main` @ `8115112` preserved (Phase 2A + Phase 2B changes uncommitted; `dev.db` preserved).

---

## 1. Files Created and Modified

- **Created:**
  - `server/src/services/houseService.ts`
  - `server/src/routes/houses.routes.ts`
  - `server/tests/houses.test.ts`
  - `docs/PHASE_2B_COMPLETION_REPORT.md`
- **Modified:**
  - `shared/src/validators.ts` (added `code` to `updateHouseSchema`, `sortBy`/`sortDir` to `houseListQuerySchema`)
  - `shared/src/types.ts` (added `availableCapacity` to `HouseItem`)
  - `server/src/routes/index.ts` (mounted `/api/houses`)
  - `DEVELOPMENT_STATUS.md`
  - `docs/PHASE_2_IMPLEMENTATION_PLAN.md`

---

## 2. API Endpoints & Permissions

All endpoints require `requireAuth` and valid CSRF token on state-changing cookie requests:

| Method & Path | Allowed Roles | Denied (403) | Purpose |
|---|---|---|---|
| `GET /api/houses` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | Paginated, searchable, filterable, sortable house list with live occupancy & available capacity |
| `POST /api/houses` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Register new house (defaults to `ACTIVE`) |
| `GET /api/houses/:id` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | Retrieve house details & occupancy |
| `PATCH /api/houses/:id` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Update house info/code/capacity |
| `PATCH /api/houses/:id/status` | `ADMIN`, `MANAGER` | `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER` | Transition status (`ACTIVE`, `INACTIVE`, `MAINTENANCE`) |
| `GET /api/houses/:id/flocks` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | List flocks assigned to house |
| `GET /api/houses/:id/history` | `ADMIN`, `MANAGER`, `WORKER` | `DISPATCHER`, `DRIVER`, `CUSTOMER` | Retrieve `FlockEvent` history involving house |

---

## 3. Business Rules & Security Findings

- **Canonical Occupancy (`getHouseOccupancyMap`):** Sums `currentPopulation` and counts `ACTIVE` flocks grouped by `houseId` so occupancy and `availableCapacity` are computed consistently in one place.
- **Unique Codes & Capacity Guards:** Duplicate `code` returns `409 Conflict`; reducing `capacity` below `currentOccupancy` returns `400 Bad Request`; positive integer capacity enforced by Zod.
- **Safe Status Transitions:** Setting `INACTIVE` or `MAINTENANCE` is blocked (`400`) inside `prisma.$transaction` while `activeFlockCount > 0`. Closed flocks do not block deactivation.
- **Audit Logging:** `HOUSE_CREATED`, `HOUSE_UPDATED`, `HOUSE_CAPACITY_CHANGED`, and `HOUSE_STATUS_CHANGED` recorded via `audit.service.ts` with acting `userId`, `entity: 'House'`, `entityId`, `detail`, and `ipAddress`.

---

## 4. Verification Results

- **`npm test`:** **97/97 passed, 0 failed**:
  - `@ziwani/shared`: **11/11 passed**
  - `@ziwani/server`: **66/66 passed** (`houses.test.ts` 7/7 test suites covering all 22 scenarios + `auth.test.ts` 17 + `users.test.ts` 21 + `admin.test.ts` 17 + `phase2a-models.test.ts` 4)
  - `@ziwani/client`: **20/20 passed**
- **`npm run typecheck`:** **0 errors** across `shared`, `server`, and `client`.
- **`npm run build`:** Passed (`vite build` in `3.15s`).
- **Prisma:** `prisma validate` and `prisma migrate status` passed (2 migrations, schema up to date).

---

## 5. Known Limitations & Next Step

- **Known Limitations:** House Management frontend pages (`Phase 2C`) and Flock Management APIs (`Phase 2D`) are not built yet; `Today` / `AdminDashboard` house counts remain pending until Phase 2G wiring.
- **Recommended Next Step:** Review this report and approve starting **Phase 2C: House Management Frontend**.
