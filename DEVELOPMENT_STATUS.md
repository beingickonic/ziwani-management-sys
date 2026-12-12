# Development status

## Phase 0: workspace and architecture (committed `48f2504`)
- Monorepo layout, `.gitignore`, `docs/ARCHITECTURE.md`, `docs/design/LANDING_INSPECTION.md`.

## Phase 1: foundation, authentication, RBAC, landing, shell (committed `658f4f2`, `644f025`)
- **Features implemented:** Node.js 26.15.0 LTS pinning, npm workspaces (`shared`, `server`, `client`), Prisma SQLite schema (`User`, `LoginAttempt`, `AuditLog`, `Notification`) and initial migration `20261212014632_init`, HTTP-only cookie + HMAC CSRF auth, 5-attempt lockout, `tokenVersion` session revocation, 6-role RBAC, Tailwind 3.4 design system, public landing page, login/register pages, role-aware app shell, `README.md`.
- **Tests:** 61/61 automated tests + 81/81 Phase 1 browser E2E checks passed.

## Admin Dashboard Milestone — Steps 1–4 (complete, ready for commit)
- **Phase / Scope:** Live Admin Dashboard, User & Role Management, Audit Logs, and Notifications (no Phase 2 farm modules started).
- **Features implemented (live against SQLite):**
  - `GET /api/dashboard/admin`: live user statistics (`total`, `active`, `pendingCustomers`, `disabled`, `lockedOut`, `byRole`), pending customer list, latest audit events, unread notification count, and DB health (`SELECT 1`). Unbuilt farm/finance/sales modules return explicit `null` (`Awaiting module`) with zero fabricated numbers.
  - Complete User Management (`/users`, `GET/POST /api/users`, `GET/PATCH /api/users/:id`, `POST /api/users/:id/reset-password`): directory with search/role/status filters, staff creation, role/status updates, self-disable and last-admin guards, immediate `tokenVersion` session revocation, and customer approve/reject workflow.
  - Read-only Audit Log API (`GET /api/audit-logs`) and filterable `AuditLogPanel`.
  - User-scoped Notifications API (`GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`) and `NotificationsDrawer` in `TopBar`.
- **Database changes:** None (reused existing Phase 1 schema; `server/prisma/dev.db` preserved).
- **Tests & Build:**
  - `npm test`: 80/80 passed (`shared` 5/5, `server` 55/55, `client` 20/20).
  - `npm run typecheck`: 0 errors across `shared`, `server`, `client`.
  - `npm run build`: `vite build` passed.
  - `admin-verify.mjs`: 23/23 browser E2E, RBAC, and responsive (`1024px`, `768px`, `390px`, `360px`) checks passed with exit code `0`.
- **Outstanding / Future Modules:**
  - `MANAGER`/`WORKER` `Today` view still uses clearly labelled demonstration data (`mockToday.ts`) and quick-add modals (`RecordEggsModal`, `RecordWeightModal`) do not persist to the server yet.
  - Farm operations (`Flocks and houses`, `Eggs`, `Feed`, `Health`), `Finance`, `Suppliers`, `Customers`, `Orders`, `Deliveries`, `Reports`, `/home`, and `/driver` remain Phase 2+ placeholders.
- **Security concerns:** None open; all admin routes enforce `requireAuth` + `requireRole('ADMIN')`, notifications enforce `userId` ownership, and no secrets or `.env` files are tracked.
- **Recommended next phase:** Commit Admin Dashboard milestone after review, then begin Phase 2 (Houses & Flocks).
