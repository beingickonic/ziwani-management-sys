# Ziwani Management — Phase 3A Pre-Implementation Audit

**Phase:** 3A — Egg Production and Collection  
**Status:** Audit complete; approved scope ready for implementation  
**Baseline:** Phases 1 and 2A–2G complete (`8115112` preserved, 131/131 tests passing)

---

## 1. Existing Infrastructure Reused

- **Models (`server/prisma/schema.prisma`):** `House`, `Flock`, `FlockEvent`, `User`, `AuditLog` (SQLite dev, PostgreSQL-ready string enums validated in `@ziwani/shared`).
- **Services:** `audit` (`server/src/services/audit.service.ts`), `getAdminDashboard` / `getFarmOverview` (`server/src/services/dashboard.service.ts`).
- **Auth & RBAC:** `requireAuth`, `requireRole` (`server/src/middleware/auth.ts`), CSRF protection, `asyncHandler`, `HttpError` helpers.
- **Frontend:** `AppLayout`, `DataTable`, `Panel`, `PageHeader`, `Modal`, `StatusDot`, `LineChart`, `BarChart`, `ToastProvider`, `formatDate`, `formatNumber`.

---

## 2. Schema Changes Required

No existing tables or production records are modified; two new models and inverse relations on `User`, `House`, and `Flock` are added:

1. **`EggPackagingUnit`**
   - `id`, `code` (`@unique`, normalized uppercase), `name`, `eggsPerUnit` (`Int`, strictly `>= 1`), `isDefault` (`Boolean`), `isActive` (`Boolean`), `createdById`, `createdAt`, `updatedAt`.
   - Allows administrators to configure packaging conversions (e.g. Individual egg = 1, or farm-specific trays/crates) without hardcoding `30`.
2. **`EggCollection`**
   - `id`, `collectionDate` (`DateTime`, UTC midnight), `flockId`, `houseId`, `normalEggs`, `smallEggs`, `crackedEggs`, `damagedEggs`, `totalEggs`, `liveBirdsAtCollection`, `notes`, `recordedById`, `updatedById`, `createdAt`, `updatedAt`.
   - `@@unique([flockId, collectionDate])` prevents duplicate daily collection records per flock/date.
   - `liveBirdsAtCollection` snapshots `flock.currentPopulation` at recording time so historical laying rates remain accurate after subsequent mortality or additions.

---

## 3. Business Rules & Invariants

- **Canonical Unit:** All egg counts are stored internally as integer individual eggs. Packaging conversions are display/entry helpers derived from `EggPackagingUnit.eggsPerUnit`.
- **Grade Reconciliation:** `totalEggs === normalEggs + smallEggs + crackedEggs + damagedEggs`, with each grade `>= 0` and `totalEggs >= 1`.
- **Flock & House Validation:** Only `ACTIVE` flocks in `ACTIVE` houses may receive collection records; `houseId` must match `flock.houseId` when supplied.
- **Laying Rate:** Calculated only for laying-eligible flocks (`poultryType === 'LAYER'` or `purpose === 'EGG_PRODUCTION' | 'DUAL_PURPOSE'`) with `liveBirdsAtCollection > 0`:
  $$\text{Laying rate (\%)} = \frac{\text{totalEggs}}{\text{liveBirdsAtCollection}} \times 100$$
  Non-laying flocks (e.g. `BROILER` / `MEAT`) return `layingRatePct: null` and render as `N/A`.
- **Historical Preservation:** No delete endpoint for `EggCollection`. `PATCH /api/eggs/collections/:id` permits updating grade counts and `notes` while preserving `flockId`, `houseId`, and `collectionDate`, and records `EGG_COLLECTION_UPDATED` in `AuditLog`.
- **Multi-Farm SaaS Readiness:** Packaging definitions and egg collections are isolated in dedicated models linked to `House`/`Flock` so a future `farmId` tenant key can be added without refactoring domain logic.

---

## 4. API Endpoints & Permissions

| Endpoint | ADMIN | MANAGER | WORKER | DISPATCHER / DRIVER / CUSTOMER |
|---|---|---|---|---|
| `GET /api/eggs/collections` | 200 | 200 | 200 | 403 |
| `GET /api/eggs/collections/:id` | 200 | 200 | 200 | 403 |
| `POST /api/eggs/collections` | 201 | 201 | 403 | 403 |
| `PATCH /api/eggs/collections/:id` | 200 | 200 | 403 | 403 |
| `GET /api/eggs/summary` | 200 | 200 | 200 | 403 |
| `GET /api/eggs/packaging` | 200 | 200 | 200 | 403 |
| `POST /api/eggs/packaging` | 201 | 403 | 403 | 403 |
| `PATCH /api/eggs/packaging/:id` | 200 | 403 | 403 | 403 |

*Accountability note:* Because house-level worker assignments are not yet implemented, `WORKER` remains read-only on egg collection and packaging endpoints in Phase 3A.

---

## 5. Implementation Sequence

1. Back up `server/prisma/dev.db` and add `EggPackagingUnit` and `EggCollection` to `server/prisma/schema.prisma` + run `prisma migrate dev`.
2. Add `@ziwani/shared` constants, types, and Zod validators for egg collections, packaging units, and summaries.
3. Implement `server/src/services/eggs.service.ts` and `server/src/routes/eggs.routes.ts` (mounted at `/api/eggs`) + `server/tests/eggs.test.ts`.
4. Build `client/src/services/eggs.ts`, `EggsPage.tsx` (`/eggs`), collection form/detail modals, packaging configuration panel, production charts, and integrate live egg metrics into `TodayPage.tsx` (`AdminDashboardView` and `StaffOperationalView`).
5. Add client tests (`EggsPage.test.tsx`, `TodayPage.test.tsx`), run `npm test`, `npm run typecheck`, `npm run build`, Prisma checks, and isolated browser E2E + responsive QA (`1440px`, `1024px`, `768px`, `390px`, `360px`), then write `docs/PHASE_3A_COMPLETION_REPORT.md`.
