# Ziwani Management — Admin Dashboard Implementation Plan

**Date:** 2026-12-12  
**Prerequisite:** Approval of `docs/ADMIN_DASHBOARD_AUDIT.md` and this plan.  
**Constraint:** Preserve existing auth, server-side RBAC, migration history, Phase 0 baseline (`48f2504`), Phase 1 commit (`658f4f2`), and the approved Ziwani visual identity (`#1F4D3A`, `#F6F4EE`, `#E8A317`, `#5E8C61`, `Public Sans`).

---

## Key Architectural Constraint

Because the current database only contains Phase 1 identity models (`User`, `LoginAttempt`, `AuditLog`, `Notification`), **real** Admin Dashboard capabilities fall into two categories:
1. **Immediate (buildable now on existing schema + lightweight admin endpoints):** User & role management, customer approval queue, password reset UI, audit log viewer, notification centre, and the Admin Dashboard shell/layout with honest empty/pending-module states (removing fabricated numbers where real data is requested, or clearly isolating demo mode).
2. **Progressive (wired as each operational domain is added):** Farm KPIs & house board (Houses/Flocks/Eggs), operational alerts (Feed/Health), financial summaries & charts (Finance/Procurement), and sales/dispatch metrics (Orders/Deliveries).

---

## Ordered Implementation Sequence

### Step 1 — Accurate Dashboard Contracts & Backend Admin Endpoints (Immediate)
1. **Shared contracts (`@ziwani/shared`):**
   - Add Zod schemas and TypeScript types for user listing/filtering, staff creation, role/status updates, audit log queries, notification read state, and dashboard date-range query params.
2. **Users & Role Management API (`server/src/routes/users.routes.ts`, `users.service.ts`):**
   - `GET /api/users` (paginated, filterable by `role`, `status`, search by `fullName`/`email`).
   - `POST /api/users` (admin creates staff accounts: `ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`).
   - `PATCH /api/users/:id` (update `role` or `status` `ACTIVE`/`DISABLED`, incrementing `tokenVersion` on disable or role change, preventing self-lockout of the last active `ADMIN`, logging to `AuditLog`).
3. **Audit Logs & Notifications API:**
   - `GET /api/audit-logs` (`ADMIN`-only, paginated, filterable by `action`, `userId`, date range).
   - `GET /api/notifications` and `PATCH /api/notifications/:id/read` (scoped to `req.auth.user.id`).
4. **Tests:** Supertest + Vitest tests for all new endpoints, RBAC (`403` for non-`ADMIN`), self-disable guard, and `tokenVersion` revocation.

### Step 2 — Admin Dashboard Summary Endpoint (`GET /api/dashboard/admin`)
1. Create `server/src/services/dashboard.service.ts` and `server/src/routes/dashboard.routes.ts` (`requireAuth`, `requireRole('ADMIN', 'MANAGER')`, with financial fields gated/scoped per role matrix).
2. Return **live** counts from existing tables (`pendingCustomers`, `activeUsersByRole`, `unreadNotifications`, `recentAuditEvents`) plus explicit `moduleStatus` / `null` flags for unbuilt domains (Flocks, Eggs, Feed, Health, Finance, Orders/Deliveries) so the frontend never fabricates numbers.
3. Add server tests verifying `ADMIN` access, `403` for `WORKER`/`CUSTOMER`/`DRIVER`/`DISPATCHER`, and accurate DB counts.

### Step 3 — Executive KPI Cards & Admin Dashboard Page (`client/src/pages/TodayPage.tsx` / Admin Overview)
1. Wire the Admin Dashboard to `GET /api/dashboard/admin` via TanStack Query with loading, error, and empty states.
2. Render **Executive KPI cards** in the approved flat bordered grid (`bg-white`, `border-border`, `tabular-nums`):
   - Live now: **Pending customer approvals**, **Active staff & users**.
   - Ready-for-data slots (showing `—` + *"Awaiting module"* until Phase 2+): Active birds, Eggs collected today, Daily production rate, Sales, Expenses, Net operating result, Outstanding customer balances.
3. Add **Date-range filter** bar (`Today`, `7 days`, `14 days`, `30 days`, custom `DD/MM/YYYY`) synced to query params.

### Step 4 — Management, Approvals & Activity Logs UI (`client/src/pages/UsersPage.tsx` & Admin Sections)
1. Upgrade `/users` from approvals-only to full **User & Role Management**:
   - Pending customer approvals queue (existing Approve/Reject).
   - Staff & user directory table with role/status filters, **Create staff** modal, **Disable/Activate** action, and **Reset password** modal (calling existing `POST /api/users/:id/reset-password`).
2. Add **Recent Admin & Security Activity** panel (`AuditLog` feed) and **Notifications** drawer in `TopBar.tsx` (wired to `/api/notifications`).

### Step 5 — Operational & Financial Widgets (Progressive Wiring as Domains Land)
As each operational domain is implemented in subsequent phases, replace the `null` / *"Awaiting module"* dashboard slots in `dashboard.service.ts` without changing the dashboard UI shell:
1. **Houses, Flocks & Eggs (Phase 2/3):** Wire total active birds, eggs collected today, daily laying rate, live `House board` table, and 14-day egg production `LineChart`.
2. **Feed, Health & Inventory (Phase 3/4):** Wire low-stock feed/medicine alerts and due/overdue vaccination alerts into `Needs attention`.
3. **Finance & Procurement (Phase 4/5):** Wire integer-cent `Sales recorded`, `Cash received`, `Expenses incurred`, `Net operating result`, `Customer receivables`, `Supplier payables`, and 7/14/30-day revenue vs. expenses `BarChart` following Phase B.4 accounting rules.
4. **Orders & Deliveries (Phase 6/7):** Wire pending orders and active deliveries into the operational overview.

### Step 6 — Responsive, Accessibility & Verification Gate
- Verify all Admin Dashboard views and modals at `1440px`, `1024px`, `768px`, `390px`, and `360px` (0 horizontal overflow).
- Run `npm test`, `npm run typecheck`, `npm run build`, and Playwright E2E checks.

---

## Acceptance Criteria for Admin Dashboard Completion (Immediate Scope: Steps 1–4)

- [x] `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id`, `GET /api/audit-logs`, `GET /api/notifications`, and `GET /api/dashboard/admin` implemented with Zod validation and `requireRole('ADMIN')`.
- [x] Zero fabricated/mock KPIs presented as real farm data; unbuilt domain metrics clearly indicate their module dependency.
- [x] Admin can create staff, filter users, approve/reject customers, disable/enable accounts, and reset passwords from the UI.
- [x] Admin can view real `AuditLog` entries and read/dismiss `Notification` items in `TopBar`.
- [x] All server & client unit/integration tests, TypeScript checks, production build, and responsive checks (`1440px`–`360px`) pass with 0 errors.
