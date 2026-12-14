# Phase 3C.5.5 — Dashboard Integration Implementation Plan

**Prerequisite:** Phase 3C.5.5A Audit (`docs/PHASE_3C_5_5_A_DASHBOARD_INTEGRATION_AUDIT.md`)  
**Status:** Proposed — awaiting explicit approval before starting Stage 3C.5.5B.

---

## Stage 3C.5.5B — Shared Contracts & Backend Dashboard Aggregation (Complete)

### Scope
1. **Shared Types & Validators (`shared/src/types.ts`, `shared/src/validators.ts`):**
   - Add `TreatmentSummary`, `WithdrawalSummary`, and `HealthOperationsDashboardSummary` interfaces.
   - Add `healthOperationsDashboardQuerySchema` (`days` 1–365 default `30`, `nearExpiryDays` 1–180 default `30`, `expiringSoonDays` 1–30 default `3`).
2. **Treatment Summary (`server/src/services/treatment.service.ts`):**
   - Implement `getTreatmentSummary(days = 30)`:
     - Status counts (`PLANNED`, `ACTIVE`, `COMPLETED`, `DISCONTINUED`).
     - Overdue active/planned treatments (`endDate < todayUtcIso()`).
     - Active/planned treatment attention list (top 8).
     - Recent actual `TreatmentAdministration` records (top 8, strictly separate from `AuditLog` lifecycle events).
   - Expose `GET /api/poultry-health/treatments/summary` (`ADMIN`, `MANAGER`, `WORKER`).
3. **Withdrawal Summary (`server/src/services/withdrawal.service.ts`):**
   - Implement `getWithdrawalSummary(expiringSoonDays = 3)` reusing `isDateWithdrawalRestricted` and `WITHDRAWAL_INCLUDE`:
     - Currently blocking `ACTIVE` `EGG` and `MEAT` restrictions on `todayUtcIso()`, including next eligible date (`endDate + 1 day`).
     - Restrictions expiring within `expiringSoonDays`.
     - Expired-but-historically-`ACTIVE` count/list (`status = 'ACTIVE'` and `endDate < todayUtcIso()`).
     - Recent `CLEARED` and `SUPERSEDED` counts (last 14 days).
   - Expose `GET /api/poultry-health/withdrawals/summary` (`ADMIN`, `MANAGER`, `WORKER`).
4. **Unified Health Operations Aggregator (`server/src/services/dashboard.service.ts`, `server/src/routes/dashboard.routes.ts`):**
   - Implement `getHealthOperationsDashboard(query, role)` using `Promise.all` over:
     - `getPoultryHealthSummary(query.days)`
     - `getVaccinationSummary()`
     - `getMedicationInventorySummary(query.nearExpiryDays)`
     - `getTreatmentSummary(query.days)`
     - `getWithdrawalSummary(query.expiringSoonDays)`
   - Expose `GET /api/dashboard/health-operations` (`ADMIN`, `MANAGER`, `WORKER`; `403` for `DISPATCHER`, `DRIVER`, `CUSTOMER`).
   - Zero mutations on read; no automatic reminder sync; preserve `WORKER` read-only and privacy boundaries.

### Verification Gate (3C.5.5B)
- Unit/integration tests for `getTreatmentSummary`, `getWithdrawalSummary`, and `GET /api/dashboard/health-operations` (covering overlapping egg/meat blocks, expired-but-active vs blocking, zero-stock/empty states, and 6-role RBAC).
- `npm test`, `npm run typecheck`, `npm run build` pass.

---

## Stage 3C.5.5C — Frontend Dashboard Integration (`ADMIN`, `MANAGER`, `WORKER`) (Complete)

### Scope
1. **Frontend Service (`client/src/services/dashboard.ts`):**
   - Add `healthOperations(params)` calling `GET /api/dashboard/health-operations`.
2. **`TodayPage.tsx` (`AdminDashboardView` & `StaffOperationalView`):**
   - Replace the 3 separate health/vaccination/medication queries with the single `healthOperations` query (reducing mount requests and unifying loading/error/retry handling).
   - Update `AdminDashboardView` `moduleRows` so `Vaccinations, medications, treatments & withdrawals` accurately reflects `Live` status with real counts.
   - Keep `AdminDashboardView` admin-only sections (`Accounts by role`, `Pending customer approvals`, `AuditLogPanel`, `System health`) intact.
   - Keep `StaffOperationalView` role-aware (`canManage` true for `MANAGER`, false for `WORKER`).
3. **`FarmOperationalSection.tsx`:**
   - Add **Withdrawal Compliance** panel (Egg & Meat active blocks, expiring soon, expired-still-active, affected flocks, next eligible dates, link to `/health`).
   - Add **Treatments & Recent Administrations** panel (planned/active/overdue counts + recent actual administrations separated from lifecycle plans).
   - Enhance **Medication Inventory** panel to display `lowStockAlerts` and `expiryAlerts` items (not just counts).
   - Enhance **Poultry Health** panel to surface active/recent incidents alongside observations and follow-ups, and clarify manual vaccination reminder sync availability for `ADMIN`/`MANAGER` only.
   - Preserve Ziwani design tokens (`Pine #1F4D3A`, `Paper #F6F4EE`, `Amber #E8A317`, `Field Green #5E8C61`, Public Sans) and avoid redundant KPI cards or mock data.

### Verification Gate (3C.5.5C)
- Update/add `TodayPage.test.tsx` tests covering `ADMIN`, `MANAGER`, and `WORKER` views, withdrawal warnings, treatment vs administration separation, and error/retry states.
- `npm test`, `npm run typecheck`, `npm run build` pass.

---

## Stage 3C.5.5D — Full Integration, Security, Responsive & Regression QA

### Scope
1. Verify all 6 roles (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`) across API and UI.
2. Run full Playwright browser E2E against an isolated test database across `1440px`, `1024px`, `768px`, `390px`, and `360px` viewports with zero horizontal overflow and zero console/network errors.
3. Verify `server/prisma/dev.db` is untouched (`0` delta across all 23 tables) and re-verify PostgreSQL readiness notes.
4. Produce `docs/PHASE_3C_5_5_COMPLETION_REPORT.md` and update `DEVELOPMENT_STATUS.md`.
