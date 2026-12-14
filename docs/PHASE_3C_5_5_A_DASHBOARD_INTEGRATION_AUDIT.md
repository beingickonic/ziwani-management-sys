# Phase 3C.5.5A — Dashboard Integration Discovery & Audit

**Phase:** 3C.5.5A (Discovery & Planning Only — Read-Only Audit)  
**Date:** 2026-12-14  
**Scope:** Audit of existing Ziwani Management dashboards (`ADMIN`, `MANAGER`, `WORKER`) and integration plan for completed poultry health, vaccination, medication inventory, treatment management, and withdrawal restriction modules.  
**Status:** Complete — awaiting explicit authorization before Phase 3C.5.5B.

---

## 1. Existing Dashboard Architecture

### 1.1 Frontend Entry, Routing & Navigation
- **Route & Entry:** `/today` renders `TodayPage` (`client/src/pages/TodayPage.tsx`), guarded in `client/src/app/App.tsx` by `<RequireAuth>` and `<RequireRole roles={['ADMIN', 'MANAGER', 'WORKER']} />`.
- **Navigation (`client/src/lib/navigation.ts`):**
  - `ADMIN`, `MANAGER`, `WORKER` share the `Farm` nav group (`Today`, `Houses`, `Flocks`, `Eggs`, `Feed`, `Health`) and mobile bottom tabs (`Today`, `Records` -> `/eggs`).
  - `ADMIN` additionally has `Users and approvals` (`/users`); `ADMIN` and `MANAGER` additionally have `Money`, `Sales`, and `Insights` groups.
  - `DISPATCHER`, `DRIVER`, and `CUSTOMER` cannot access `/today` (`CUSTOMER` -> `/home`, `DRIVER` -> `/driver`, `DISPATCHER` -> `/orders` / `/deliveries`).
- **Role-Split in `TodayPage.tsx`:**
  - `ADMIN` -> `AdminDashboardView` (system health, user/role counts, Farm & Finance KPI summary, shared `FarmOperationalSection`, pending customer approvals, `AuditLogPanel`, and module status list).
  - `MANAGER` -> `StaffOperationalView` (`canManage={true}`) with quick links to `/houses` and `/flocks`, rendering `FarmOperationalSection`.
  - `WORKER` -> `StaffOperationalView` (`canManage={false}`) with read-only header description and no management links/actions, rendering `FarmOperationalSection`.

### 1.2 Shared vs. Role-Specific Components
- **Shared Component (`client/src/features/dashboard/FarmOperationalSection.tsx`):**
  - Used by `ADMIN`, `MANAGER`, and `WORKER`.
  - Currently renders:
    1. 4-card Farm KPI strip (`Active birds`, `Active flocks`, `Active houses`, `Available capacity`).
    2. `Operational alerts` (house capacity, maintenance, inactive house with active flock, zero-bird active flock).
    3. `House occupancy` table + `Population activity` period selector (`7`, `14`, `30`, `90` days).
    4. `Active flock overview` table + `Recent farm activity` (`FlockEvent`) table.
    5. `Egg production (today & 14-day trend)` + `Recent egg collections` (if `eggSummary` loaded).
    6. `Feed stock & consumption` + `Recent feed movements` (if `feedSummary` loaded).
    7. `Poultry health & follow-ups` + `Recent health observations` (if `healthSummary` loaded).
    8. `Vaccinations & schedule reminders` (if `vaccinationSummary` loaded).
    9. `Medication inventory & expiry` (if `medicationSummary` loaded).
- **Admin-Only Components:**
  - `AdminDashboardView` inline sections: user-stat strip, `Accounts by role`, `Farm & finance KPIs` (with honest `Awaiting Orders` / `Awaiting Finance` placeholders), `Pending customer approvals` table with `Approve`/`Reject` mutations, `AuditLogPanel` (`client/src/features/admin/AuditLogPanel.tsx`), and `Module status` list.
- **Loading, Error, and Empty States:**
  - `AdminDashboardView` blocks on `adminQuery`, `farmQuery`, `eggsQuery`, and `feedQuery` (`isLoading` / `isError` with retry).
  - `StaffOperationalView` blocks on `farm-overview`, `eggsQuery`, `feedQuery` for loading, and only errors if `farm-overview` fails.
  - **Gap:** `healthQuery`, `vaccinationQuery`, and `medicationQuery` are silently omitted (`healthSummary ? ... : null`) if loading or errored, with no inline error/retry feedback.
- **Legacy Note:** `client/src/features/dashboard/DashboardActions.tsx` (used by `AddMenu` in `AppLayout`) still references `getMockToday()` for quick-add modals (`RecordEggsModal`, `RecordWeightModal`); `TodayPage.tsx` itself uses live APIs exclusively.

### 1.3 Known Stale Copy in `TodayPage.tsx`
- Lines 196–198 of `client/src/pages/TodayPage.tsx` (`moduleRows`) still display:
  - `Procurement & vaccinations/treatments — Awaiting module — Scheduled for Phase 3C.3–3E`
- Vaccinations (3C.3), Medication Inventory (3C.4), Treatments & Administrations (3C.5.2–3C.5.3), and Withdrawal Restrictions (3C.5.4) are now live and should be accurately reflected.

---

## 2. Existing Dashboard APIs & Data Sources

| Endpoint / Service | Roles | Current Dashboard Usage |
|---|---|---|
| `GET /api/dashboard/admin` (`getAdminDashboard`) | `ADMIN` | User counts, pending customers, recent audit logs, unread notifications, DB ping (`SELECT 1`). |
| `GET /api/dashboard/farm-overview?days=30` (`getFarmOverview`) | `ADMIN`, `MANAGER`, `WORKER` | Houses, flocks, population events, capacity/status alerts, recent `FlockEvent`s. |
| `GET /api/eggs/summary?days=14` (`getEggSummary`) | `ADMIN`, `MANAGER`, `WORKER` | Today's egg counts by grade, 14-day trend, recent collections. |
| `GET /api/feed/summary?days=14` (`getFeedSummary`) | `ADMIN`, `MANAGER`, `WORKER` | Total feed stock (grams), today's consumption, low-stock alerts, recent movements. |
| `GET /api/poultry-health/summary?days=...` (`getPoultryHealthSummary`) | `ADMIN`, `MANAGER`, `WORKER` | Open/monitoring/resolved/critical-high incident counts, pending follow-ups, period mortality, recent incidents/observations, upcoming vet/incident follow-ups. |
| `GET /api/poultry-health/vaccinations/summary` (`getVaccinationSummary`) | `ADMIN`, `MANAGER`, `WORKER` | Upcoming, overdue, postponed, and recent (14d) vaccination counts & lists. |
| `GET /api/poultry-health/medications/summary?nearExpiryDays=30` (`getMedicationInventorySummary`) | `ADMIN`, `MANAGER`, `WORKER` | Active meds, available batches, low-stock alerts, near-expiry/expired batch counts & alerts, recent stock movements. |

---

## 3. Poultry Health & Treatment Integration Opportunities

### 3.1 Poultry Health (Already Partially Integrated — Enhancements Needed)
- **Existing Source:** `getPoultryHealthSummary(days)` in `server/src/services/poultryHealth.service.ts`.
- **Available Data:** `openIncidentsCount`, `monitoringIncidentsCount`, `resolvedIncidentsCount`, `criticalHighIncidentsCount`, `pendingFollowUpsCount`, `mortalityInPeriod`, `recentIncidents`, `recentObservations`, `upcomingFollowUps` (merged incident + consultation follow-ups).
- **Gaps Identified:**
  - `recentIncidents` is returned by `getPoultryHealthSummary` but not displayed in `FarmOperationalSection.tsx` (only `recentObservations` and `upcomingFollowUps` are shown).
  - `pendingFollowUpsCount` in `poultryHealth.service.ts` sums `pendingIncidentFollowUps.length + upcomingConsultationsRaw.length` even if an incident's `followUpDate` is null, while `upcomingFollowUps` filters `followUpDate !== null`. Clarifying/aligning follow-up counts or surfacing overdue follow-ups (`followUpDate < todayIso`) adds high operational value.

### 3.2 Vaccination (Already Integrated — Clarification Needed)
- **Existing Source:** `getVaccinationSummary()` in `server/src/services/vaccination.service.ts`.
- **Manual Reminder Sync:** `POST /api/poultry-health/vaccinations/reminders/sync` (`ADMIN`, `MANAGER` only) creates deduplicated `Notification` rows for overdue/due-soon schedules. **No automatic background reminder scheduler exists.** The dashboard must not claim automatic reminders exist; `ADMIN` and `MANAGER` can optionally see a clear note/link to `/health` (`Vaccinations` tab) for manual reminder sync.

### 3.3 Treatments & Medication Administrations (Currently Missing from Dashboard)
- **Existing Sources:**
  - `server/src/services/treatment.service.ts`: `listTreatments`, `getTreatmentById`, `listTreatmentAdministrations`, `listTreatmentEvents`.
  - **Missing:** No `getTreatmentSummary()` service function or `/api/poultry-health/treatments/summary` endpoint exists.
- **Required Separation:**
  - **Treatment Plans (Lifecycle):** `PLANNED`, `ACTIVE`, `COMPLETED`, `DISCONTINUED` (from `Treatment` table, with `AuditLog` lifecycle history).
  - **Actual Medication Administrations:** `TreatmentAdministration` records (`eventDate`, `birdsAdministered`, `quantityIssuedUnits`, `displayQuantity`, `displayUnit`, `batchNumber`, `administeredByName`).
- **Operational Data to Surface:**
  - Counts of `PLANNED` and `ACTIVE` treatments (plus `COMPLETED` / `DISCONTINUED` in period or total).
  - Active/planned treatments with upcoming or overdue `endDate` (`endDate < todayIso` while still `PLANNED`/`ACTIVE`).
  - Recent `TreatmentAdministration` records (farm-wide recent administrations, distinct from treatment plan updates).

---

## 4. Medication & Withdrawal Integration Opportunities

### 4.1 Medication Inventory & Reconciliation
- **Existing Source:** `getMedicationInventorySummary(nearExpiryDays)` in `server/src/services/medication.service.ts` (reuses `Medication`, `MedicationBatch`, and `MedicationStockMovement` ledger).
- **Existing Integration:** `FarmOperationalSection.tsx` displays `activeMedicationsCount`, `lowStockMedicationsCount`, `nearExpiryBatchesCount`, `expiredBatchesCount`, and `recentMovements`.
- **Gaps Identified:**
  - `lowStockAlerts` and `expiryAlerts` arrays are already returned by `getMedicationInventorySummary` but are **not rendered** in `FarmOperationalSection.tsx` (only counts are shown, unlike `feedSummary.lowStockAlerts` which lists the specific items).
  - `reconcileMedicationBalances` (`POST /api/poultry-health/medications/reconcile`, `ADMIN`-only) is available for integrity verification in `/health` and must NOT be mutated or auto-triggered on dashboard load.

### 4.2 Withdrawal Restrictions (Currently Missing from Dashboard)
- **Existing Sources:**
  - `server/src/services/withdrawal.service.ts`: `listWithdrawals`, `getWithdrawalById`, `checkFlockWithdrawalEligibility(flockId, restrictionType, checkDateIso)`.
  - **Missing:** No `getWithdrawalSummary()` service function or `/api/poultry-health/withdrawals/summary` endpoint exists.
- **Authoritative Eligibility Rule:**
  - The dashboard must reuse `withdrawal.service.ts` / `isDateWithdrawalRestricted` / `checkFlockWithdrawalEligibility` as the single source of truth — never duplicate eligibility math in frontend components.
- **Operational Data to Surface:**
  - Currently blocking `ACTIVE` **EGG** restrictions (today within `[startDate, eggRestrictionEndDate]`) and affected active flocks.
  - Currently blocking `ACTIVE` **MEAT** restrictions (today within `[startDate, meatRestrictionEndDate]`) and affected active flocks.
  - Restrictions **expiring soon** (e.g., `endDate` within `[todayIso, todayIso + 3d]`) and upcoming eligibility date (`endDate + 1 day`).
  - **Expired but historically `ACTIVE` restrictions** (`status = 'ACTIVE'` where `endDate < todayIso`) distinguished clearly from currently blocking restrictions, plus recent `CLEARED` / `SUPERSEDED` counts so managers/admins know whether stale active records need review or clearance.

---

## 5. Role-Specific Dashboard Requirements

| Capability / Section | `ADMIN` | `MANAGER` | `WORKER` | `DISPATCHER` / `DRIVER` / `CUSTOMER` |
|---|---|---|---|---|
| System health, user counts, pending approvals, `AuditLogPanel`, module status | **Yes** | No | No | Denied (`403` / redirected) |
| Farm overview (houses, flocks, occupancy, eggs, feed) | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Poultry health incidents, observations, period mortality | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Veterinary follow-ups | **Yes** (with vet info) | **Yes** (with vet info) | **Yes (Read-only, no `vetContact`)** | Denied (`403`) |
| Vaccination schedules & overdue/upcoming alerts | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Treatment plans (active/planned/overdue) & recent administrations | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Medication stock, low-stock & expiry alerts | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Active EGG & MEAT withdrawal warnings & upcoming eligibility | **Yes** | **Yes** | **Yes (Read-only)** | Denied (`403`) |
| Links/actions to mutate (`Approve/Reject`, `Manage ...` CTAs) | **Yes** | **Yes** (farm modules only) | **No** (view-only) | Denied |

**Privacy / Security Note:**
- `WORKER` already has `vetContact` masked (`null`) in `poultryHealth.service.ts`. Any new dashboard summary endpoint returning consultation/follow-up or treatment prescriber details must not leak `vetContact`, user emails/phones, or audit logs to `WORKER` (or `MANAGER` for admin-only audit/user data).

---

## 6. Missing Backend Capabilities

1. **Treatment Summary Service & Endpoint:**
   - Add `getTreatmentSummary(days)` in `server/src/services/treatment.service.ts` (and `GET /api/poultry-health/treatments/summary` or inside a unified health-operations dashboard summary).
   - Return counts by status (`PLANNED`, `ACTIVE`, `COMPLETED`, `DISCONTINUED`), overdue active/planned treatments (`endDate < todayIso`), upcoming/active treatment list, and recent `TreatmentAdministration` items (with flock reference, medication code/name, batch number, quantity, birds administered, event date).
2. **Withdrawal Summary Service & Endpoint:**
   - Add `getWithdrawalSummary(expiringSoonDays = 3)` in `server/src/services/withdrawal.service.ts` (reusing `toWithdrawalItem` and `isDateWithdrawalRestricted` / `checkFlockWithdrawalEligibility` semantics).
   - Return currently blocking `ACTIVE` `EGG` and `MEAT` restrictions (grouped/listed with flock reference, medication, end date, and next eligible date), expiring-soon restrictions, expired-but-still-`ACTIVE` count/list, and recent `CLEARED` / `SUPERSEDED` counts.
3. **Optional Aggregated Dashboard Endpoint (`GET /api/dashboard/health-overview` or extended summary):**
   - Currently `TodayPage.tsx` issues **6–7 parallel API requests** on mount (`admin`, `farm-overview`, `egg-summary`, `feed-summary`, `poultry-health-summary`, `vaccination-summary`, `medication-summary`). Adding 2 more (`treatments/summary`, `withdrawals/summary`) would make **8–9 concurrent requests** per page load!
   - **Recommendation:** Expose `GET /api/dashboard/health-operations?days=30&nearExpiryDays=30&expiringSoonDays=3` (or keep modular `/api/poultry-health/*` summaries AND provide a single `GET /api/dashboard/health-operations` aggregator that runs `Promise.all` over `getPoultryHealthSummary`, `getVaccinationSummary`, `getMedicationInventorySummary`, `getTreatmentSummary`, and `getWithdrawalSummary` with role-aware masking). This cuts dashboard health network round-trips from 5 requests down to **1**, while preserving existing individual `/api/poultry-health/*/summary` endpoints for `/health` tabs.

---

## 7. Performance, Date/Timezone, Security & PostgreSQL Readiness

### 7.1 Performance & N+1 Risks
- **Current Risk:** `getVaccinationSummary()` fetches all `SCHEDULED`/`POSTPONED` schedules without a `take` cap, and `getMedicationInventorySummary()` fetches all `Medication` rows + `batches` and all non-zero `MedicationBatch` rows. At current farm scale this is fast, and there are no N+1 loops (Prisma `include` is used), but `TodayPage` firing 8–9 separate HTTP requests triggers redundant auth/DB connection overhead.
- **Mitigation:** Consolidate health/treatment/medication/withdrawal dashboard reads into one `Promise.all` aggregator (`GET /api/dashboard/health-operations`) and avoid duplicate `flockEvent` mortality queries where possible (note: `getFarmOverview` and `getPoultryHealthSummary` both query `FlockEvent` `MORTALITY` for `days` — acceptable if kept separate by domain, or can be noted clearly).
- **Read-Only Guarantee:** Dashboard endpoints must perform **zero mutations** (no automatic reminder sync, no automatic withdrawal status changes).

### 7.2 Date & Timezone Consistency
- All backend date helpers (`todayUtcIso()`, `formatIsoDate()`, `parseUtcDate()`) use **UTC calendar dates (`YYYY-MM-DD`)**.
- Farm operations in Meru/Nairobi, Kenya operate in **EAT (`UTC+3`)**. Between `00:00` and `02:59` EAT, UTC is still on the previous calendar day.
- **Rule for Phase 3C.5.5:** Keep UTC calendar date consistency across all existing services (`eggs`, `feed`, `poultryHealth`, `vaccination`, `medication`, `treatment`, `withdrawal`) so dashboard metrics match `/health`, `/eggs`, and `/feed` 1:1. Document timezone localization (`Africa/Nairobi`) as a coordinated future cross-cutting enhancement rather than introducing a mismatched date clock in the dashboard alone.

### 7.3 PostgreSQL Readiness
- **Carried forward from Phase 3C.5.4D:** PostgreSQL (`READ COMMITTED`) requires the partial unique index `"WithdrawalRestriction_active_admin_type_key"` on `"WithdrawalRestriction"("administrationId", "restrictionType") WHERE "status" = 'ACTIVE' AND "administrationId" IS NOT NULL` (or `Serializable` isolation) before PostgreSQL deployment.
- **Dashboard-Specific PostgreSQL Notes:**
  - All existing `schema.prisma` indexes cover the dashboard summary queries (`HealthIncident`: `[severity, status]`, `[followUpDate]`; `VaccinationSchedule`: `[status, scheduledDate]`; `MedicationBatch`: `[expiryDate]`; `Treatment`: `[flockId, status]`; `WithdrawalRestriction`: `[flockId, restrictionType, status]`, `[eggRestrictionEndDate]`, `[meatRestrictionEndDate]`).
  - Avoid case-sensitive `contains` discrepancies: summary queries use exact enum/date comparisons, which behave identically in SQLite and PostgreSQL.

---

## 8. Recommended Dashboard Layout (Preserving Ziwani Design System)

Preserve Public Sans, Pine (`#1F4D3A`), Paper (`#F6F4EE`), Amber (`#E8A317`), Field Green (`#5E8C61`), `Panel`, `DataTable`, `StatusDot`, and `LineChart`.

1. **Top KPI Strip & Operational Alerts (`FarmOperationalSection`):**
   - Keep existing 4-card Farm strip (`Active birds`, `Active flocks`, `Active houses`, `Available capacity`).
   - Surface critical **Egg/Meat Withdrawal warnings** and **Critical/High Health Incidents / Overdue Vaccinations** cleanly without duplicating KPI cards.
2. **Withdrawal Compliance Panel (New in `FarmOperationalSection`):**
   - Compact 4-stat summary (`Active Egg Blocks`, `Active Meat Blocks`, `Expiring Soon (3d)`, `Expired Still Active`) + actionable list of currently restricted active flocks with restriction type (`EGG`/`MEAT`), medication, end date, and next eligible date (`endDate + 1d`), linking to `/health` (Withdrawals).
3. **Treatments & Recent Administrations Panel (New in `FarmOperationalSection`):**
   - Compact status counts (`Active`, `Planned`, `Overdue Follow-ups`, `Administrations (14d)`) + two concise lists/tables: active/planned treatments requiring attention and recent `TreatmentAdministration` events (kept visually distinct from plan lifecycle).
4. **Enhanced Existing Health, Vaccination & Medication Panels:**
   - **Health:** Add compact active incident list alongside `recentObservations` and `upcomingFollowUps`.
   - **Vaccinations:** Keep existing counts + overdue/upcoming lists; for `ADMIN`/`MANAGER`, note manual reminder sync availability on `/health` (no claim of auto-reminders).
   - **Medication Inventory:** Render the actual `lowStockAlerts` and `expiryAlerts` items (already returned by `getMedicationInventorySummary`!) instead of counts alone.
5. **Admin Module Status Table (`TodayPage.tsx`):**
   - Update stale `Awaiting module` row so `Vaccinations, medications, treatments & withdrawals` shows `Live` with live counts, keeping `Finance` and `Customers, orders & deliveries` as `Awaiting module`.

---

## 9. Proposed Implementation Stages

See `docs/PHASE_3C_5_5_IMPLEMENTATION_PLAN.md` for the detailed staged plan:
- **Stage 3C.5.5B:** Shared types/validators + Backend summary services (`getTreatmentSummary`, `getWithdrawalSummary`, `GET /api/dashboard/health-operations`).
- **Stage 3C.5.5C:** Frontend dashboard integration (`FarmOperationalSection`, `TodayPage` for `ADMIN`, `MANAGER`, `WORKER`, error/loading states, stale module-status fix).
- **Stage 3C.5.5D:** Integration, RBAC, responsive (`1440`/`1024`/`768`/`390`/`360`), browser E2E, and regression QA.

---

## 10. Risks, Dependencies & Acceptance Criteria

- **Risks:**
  - *Second source of truth:* Calculating withdrawal eligibility in dashboard SQL/UI instead of `withdrawal.service.ts` -> **Mitigation:** reuse `isDateWithdrawalRestricted` / `withdrawal.service.ts` helpers directly.
  - *Request fan-out:* Adding more separate `useQuery` calls slows initial render -> **Mitigation:** aggregate via `GET /api/dashboard/health-operations`.
  - *Privacy leakage:* Exposing `vetContact` or admin-only data to `WORKER` -> **Mitigation:** enforce role checks and field masking in backend service.
- **Dependencies:** Completed Phases 3C.2, 3C.3, 3C.4, 3C.5.2, 3C.5.3, and 3C.5.4 (all verified passing `178/178` tests).
- **Acceptance Criteria:**
  - `ADMIN`, `MANAGER`, and `WORKER` see live, accurate health, vaccination, medication, treatment, administration, and withdrawal compliance data with zero mock data.
  - `WORKER` remains strictly read-only with no mutation controls or `vetContact` exposure; `DISPATCHER`/`DRIVER`/`CUSTOMER` receive `403`.
  - All existing tests + new dashboard integration/RBAC tests pass, `typecheck` & `build` pass, responsive E2E passes across 5 viewports, and `dev.db` remains preserved.
