# Ziwani Management — Phase 1 Debugging Pause and Handover

**Date:** 2026-12-12  
**Status:** Paused mid-verification due to third-party AI provider usage limit.  
**Git Branch:** `main`  
**Baseline Commit:** `48f2504` (`Phase 0: workspace, architecture docs, design inspection`) — preserved, no Phase 1 commit created.

---

## 1. Completed Implementation

Phase 1 application code has been written across `shared/`, `server/`, and `client/`:

- **Monorepo & Tooling:** npm workspaces (`shared`, `server`, `client`), shared TypeScript base config (`tsconfig.base.json`), Node.js `26.15.0` (`.nvmrc`, `engines` in all `package.json` files).
- **Shared Package (`@ziwani/shared`):** Role and status constants, `ROLE_HOME` routing map, integer-minor-unit money formatter (`formatKsh`, `shillingsToMinor`), Zod validation schemas (`loginSchema`, `registerSchema`, `resetPasswordSchema`, `rejectCustomerSchema`), and shared TypeScript types.
- **Database (`server/prisma/`):** Prisma SQLite schema (`User`, `LoginAttempt`, `AuditLog`, `Notification`), initial migration (`20261212014632_init`), admin seed script (`seed.ts`), and local demo seed script (`seed-demo.ts`).
- **Backend API (`server/src/`):**
  - Express app with `helmet`, `cors` (restricted to `CLIENT_ORIGIN` with credentials), `express.json` (`100kb` limit), `cookie-parser`, and central Zod/HTTP error handler.
  - Authentication service and routes (`/api/auth/login`, `/api/auth/register`, `/api/auth/me`, `/api/auth/logout`) and health check (`/api/health`).
  - Admin user-management routes (`/api/users/pending-customers`, `/api/users/:id/approve`, `/api/users/:id/reject`, `/api/users/:id/reset-password`).
  - Audit logging (`audit.service.ts`) and rate limiting (`rateLimit.ts`).
- **Frontend (`client/src/`):**
  - Tailwind CSS 3.4 theme ported and reconciled (`pine #1F4D3A`, `field #5E8C61`, `paper #F6F4EE`, `grain-amber #E8A317`, `Public Sans`, `tabular-nums`).
  - Reusable UI components (`Button`, `IconButton`, `TextField`, `SelectField`, `StatusDot`, `Panel`, `PageHeader`, `DataTable`, `Modal`, `Drawer`, `EmptyState`, `Toast`, `LineChart`, `BarChart`).
  - Auth context (`AuthContext.tsx`) and centralised API client (`lib/api.ts`) using `credentials: 'include'` and in-memory `X-CSRF-Token`.
  - Role-aware application shell (`AppLayout`, `Sidebar`, `TopBar`, `BottomBar`, `AddMenu`, `ModuleSearch`) and route guards (`RequireAuth`, `RequireRole`, `PublicOnly`).
  - Pages: `LandingPage` (converted from `docs/design/landing.html` with placeholders instead of unverified farm stats/images), `LoginPage`, `RegisterPage`, `TodayPage` (clearly labelled demonstration data + `RecordEggsModal` and `RecordWeightModal`), `UsersPage` (pending customer approvals), `HomePage`, `DriverPage`, `PlaceholderPage`, `NotFoundPage`.

---

## 2. Files Created and Modified

From `git status --short` against baseline `48f2504`:

### Deleted (`.gitkeep` placeholders replaced by real workspace structure)
- `shared/constants/.gitkeep`
- `shared/types/.gitkeep`
- `shared/validators/.gitkeep`

### Untracked / Created
- **Root:** `.nvmrc`, `26.15.0` *(unintended stray file created during `.node-version` command; leave for cleanup when resuming)*, `package.json`, `package-lock.json`, `tsconfig.base.json`
- **Shared (`shared/`):** `package.json`, `tsconfig.json`, `src/constants.ts`, `src/money.ts`, `src/money.test.ts`, `src/validators.ts`, `src/types.ts`, `src/index.ts`
- **Server (`server/`):**
  - Config & manifest: `.env.example`, `package.json`, `tsconfig.json`, `vitest.config.ts` (plus git-ignored `server/.env` and `server/prisma/dev.db`)
  - Prisma: `prisma/schema.prisma`, `prisma/migrations/migration_lock.toml`, `prisma/migrations/20261212014632_init/migration.sql`, `prisma/seed.ts`, `prisma/seed-demo.ts`
  - Source: `src/index.ts`, `src/app.ts`, `src/config/index.ts`, `src/lib/*` (`asyncHandler.ts`, `cookies.ts`, `httpError.ts`, `password.ts`, `prisma.ts`, `tokens.ts`), `src/middleware/*` (`auth.ts`, `errorHandler.ts`, `rateLimit.ts`), `src/routes/*` (`auth.routes.ts`, `health.routes.ts`, `index.ts`, `users.routes.ts`), `src/services/*` (`audit.service.ts`, `auth.service.ts`, `users.service.ts`)
  - Tests: `tests/env.ts`, `tests/globalSetup.ts`, `tests/helpers.ts`, `tests/auth.test.ts`, `tests/users.test.ts`
- **Client (`client/`):**
  - Config & entry: `index.html`, `package.json`, `postcss.config.js`, `tailwind.config.ts`, `tsconfig.json`, `vite.config.ts`, `src/main.tsx`, `src/styles/index.css`, `src/test/setup.ts`
  - App & layouts: `src/app/App.tsx`, `src/app/RouteGuards.tsx`, `src/layouts/AppLayout.tsx`, `src/layouts/Sidebar.tsx`, `src/layouts/TopBar.tsx`, `src/layouts/BottomBar.tsx`, `src/layouts/AddMenu.tsx`, `src/layouts/ModuleSearch.tsx`
  - Components: `src/components/*` (`BarChart.tsx`, `Button.tsx`, `DataTable.tsx`, `Drawer.tsx`, `EmptyState.tsx`, `IconButton.tsx`, `LineChart.tsx`, `Modal.tsx`, `PageHeader.tsx`, `Panel.tsx`, `SelectField.tsx`, `StatusDot.tsx`, `TextField.tsx`, `Toast.tsx`, `chartUtils.ts`, `components.test.tsx`, `index.ts`, `useDialog.ts`, `useElementWidth.ts`)
  - Features & services: `src/features/auth/AuthContext.tsx`, `src/features/auth/AuthShell.tsx`, `src/features/dashboard/DashboardActions.tsx`, `src/features/dashboard/RecordEggsModal.tsx`, `src/features/dashboard/RecordWeightModal.tsx`, `src/features/landing/FeatureSection.tsx`, `src/features/landing/LandingHeader.tsx`, `src/features/landing/PhotoPlaceholder.tsx`, `src/services/auth.ts`, `src/services/users.ts`
  - Lib & tests: `src/lib/api.ts`, `src/lib/cn.ts`, `src/lib/format.ts`, `src/lib/mockToday.ts`, `src/lib/mockToday.test.ts`, `src/lib/navigation.ts`, `src/lib/navigation.test.ts`, `src/lib/siteConfig.ts`
  - Pages: `src/pages/DriverPage.tsx`, `src/pages/HomePage.tsx`, `src/pages/LandingPage.tsx`, `src/pages/LoginPage.tsx`, `src/pages/LoginPage.test.tsx`, `src/pages/NotFoundPage.tsx`, `src/pages/PlaceholderPage.tsx`, `src/pages/RegisterPage.tsx`, `src/pages/TodayPage.tsx`, `src/pages/UsersPage.tsx`

---

## 3. Successful Verification Results

- **Environment:** Node.js `v26.15.0`, npm `11.21.3` verified; `npm ci` and `npx prisma generate` succeeded under Node 26.
- **Prisma:** `prisma validate` passed; `prisma migrate status` reports `1 migration found in prisma/migrations`, `Database schema is up to date!`; `npm run db:seed` created administrator `admin@ziwani.local`.
- **Shared TypeScript & Tests:**
  - `npm run typecheck -w shared` — passed (0 errors).
  - `npm run test -w shared` — **5 passed, 0 failed** (`src/money.test.ts`).
- **Server TypeScript & Tests:**
  - `npm run typecheck -w server` — passed (0 errors).
  - `npm run test -w server` — **38 passed, 0 failed** across 2 test files (`tests/auth.test.ts`: 17 tests; `tests/users.test.ts`: 21 tests), running against isolated `server/prisma/test.db`.
- **Client TypeScript & Production Build:**
  - `npm run typecheck -w client` — passed (0 errors).
  - `npm run build -w client` (`tsc -p tsconfig.json && vite build`) — passed (`dist/index.html`, `dist/assets/index-uxdjY8_o.css`, `dist/assets/index-D_kG2UJ5.js`).
- **Client Partial Tests (17 passed across 4 files in latest run):**
  - `src/lib/mockToday.test.ts` — 4 passed
  - `src/lib/navigation.test.ts` — 5 passed
  - `src/components/components.test.tsx` — 5 passed
  - `src/pages/LoginPage.test.tsx` — 3 passed, 1 failed

---

## 4. Failed Verification Results

- **Client Unit Test Suite (`npm run test -w client`):**
  - **17 passed, 1 failed** (out of 18 tests across 4 files).
  - Failing test: `src/pages/LoginPage.test.tsx > LoginPage > shows the server message inline when sign-in fails`.

---

## 5. Tests Not Yet Executed

- **Playwright Responsive & End-to-End Browser Verification:** A verification script was written to the scratch directory (`verify.mjs`) covering functional flows (login, 5-attempt lockout, customer registration & admin approval, RBAC redirects, logout, eggs/weight modals) and responsive checks at `1440px`, `1024px`, `768px`, `390px`, and `360px` with screenshots, **but it has not been executed yet**.
- **Client unit tests for `RegisterPage`, `UsersPage`, `TodayPage`, `LandingPage`, `AppLayout`:** Not yet written/run.

---

## 6. Database Status

- **Engine:** SQLite (`server/prisma/dev.db`, git-ignored).
- **Schema:** Phase 1 identity/security models only (`User`, `LoginAttempt`, `AuditLog`, `Notification`).
- **Migration:** `20261212014632_init` applied cleanly; `npx prisma migrate status` confirms the schema is up to date.
- **Seed:** `admin@ziwani.local` seeded via `npm run db:seed`. No database reset was performed.

---

## 7. Security Implementation Status

- **Implemented & tested on server:**
  - `bcryptjs` password hashing (cost 12 in production, dummy hash timing equalisation for unknown emails).
  - HTTP-only, `SameSite=Lax` session cookie (`ziwani_session`, `Secure` when `NODE_ENV=production`).
  - Stateless HMAC-SHA256 anti-CSRF token (`X-CSRF-Token`) required on state-changing cookie requests.
  - Account lockout after 5 consecutive failed logins (`423 Locked` with unlock time in `Africa/Nairobi`).
  - Customer self-registration restricted to `role: 'CUSTOMER'` and `status: 'PENDING'`; client-supplied `role`/`status` ignored.
  - Session revocation via `User.tokenVersion` increment on logout and admin password reset.
  - Server-side `requireAuth` (re-reads user role, status, and `tokenVersion` from DB on every request) and `requireRole(...)`.
  - `helmet`, restricted `cors`, `express-rate-limit` on `/login` and `/register`, Zod input validation, and `AuditLog` entries.
- **Note:** `server/.env` exists locally (git-ignored) and was not exposed.

---

## 8. Outstanding Client Test Failure

- **Failing Test:** `src/pages/LoginPage.test.tsx` > `LoginPage` > `shows the server message inline when sign-in fails`
- **Relevant Source File:** `client/src/pages/LoginPage.tsx` (lines 25–33 `onSubmit` try/catch calling `signIn(values)`; lines 53–57 `<p role="alert">`)
- **Relevant Test File:** `client/src/pages/LoginPage.test.tsx` (lines 46–55; error stack points to line 48)
- **Exact Error:**
  ```text
  FAIL  src/pages/LoginPage.test.tsx > LoginPage > shows the server message inline when sign-in fails
  ApiError: Wrong email or password.
   ❯ src/pages/LoginPage.test.tsx:48:13
       46|   it('shows the server message inline when sign-in fails', async () => {
       47|     signIn.mockImplementation(async () => {
       48|       throw new ApiError(401, 'Wrong email or password.');
         |             ^
       49|     });
       50|     setup();
  ```
- **Attempted Fixes:**
  1. **Original (`task-122.log`):** `signIn.mockRejectedValue(new ApiError(401, 'Wrong email or password.'))` with dynamic `await import('../lib/api')`. Failed at `LoginPage.test.tsx:47:30` with `ApiError: Wrong email or password.`.
  2. **Attempt 1 (`task-131.log`):** `signIn.mockImplementation(() => Promise.reject(new ApiError(401, 'Wrong email or password.')))`. Failed with the same `ApiError`.
  3. **Attempt 2 (`task-143.log`, `task-149.log`):** Moved `ApiError` to a top-level static import and used `signIn.mockImplementation(async () => { throw new ApiError(401, 'Wrong email or password.'); })`. Failed at `LoginPage.test.tsx:48:13` with `ApiError: Wrong email or password.`.
  4. **Diagnostic Test (`task-164.log`):** Ran a temporary `client/src/pages/dbg.test.tsx` (subsequently deleted) using the same `mockImplementation(async () => { throw new ApiError(...); })` and a `300ms` timeout. That diagnostic test passed (`✓ src/pages/dbg.test.tsx (1 test)`) and confirmed `<p role="alert" ...>Wrong email or password.</p>` was rendered in the DOM.
- **Root Cause Status:** **Not yet established.** Debugging paused before determining why `LoginPage.test.tsx` still surfaces the `ApiError` as an unhandled rejection/error under Vitest while `dbg.test.tsx` passed.

### Preserved Log Extracts

#### `task-122.log` (full client test + build run)
```text
 ✓ src/components/components.test.tsx (5 tests) 799ms
 ❯ src/pages/LoginPage.test.tsx (4 tests | 1 failed) 1249ms
   ❯ LoginPage (4)
     ✓ renders the form with correct autocomplete attributes and a register link 287ms
     ✓ shows inline errors for empty fields 129ms
     ✓ shows an inline error for an invalid email format 416ms
     × shows the server message inline when sign-in fails 410ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  src/pages/LoginPage.test.tsx > LoginPage > shows the server message inline when sign-in fails
ApiError: Wrong email or password.
 ❯ src/pages/LoginPage.test.tsx:47:30
     45|   it('shows the server message inline when sign-in fails', async () =>…
     46|     const { ApiError } = await import('../lib/api');
     47|     signIn.mockRejectedValue(new ApiError(401, 'Wrong email or passwor…
       |                              ^
     48|     setup();
     49|     await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed | 3 passed (4)
      Tests  1 failed | 17 passed (18)
```

#### `task-156.log` (isolated `LoginPage.test.tsx` rerun after static import change)
```text
 ❯ src/pages/LoginPage.test.tsx (4 tests | 1 failed) 1239ms
     ❯ LoginPage (4)
       ✓ renders the form with correct autocomplete attributes and a register link 318ms
       ✓ shows inline errors for empty fields 104ms
       ✓ shows an inline error for an invalid email format 414ms
       × shows the server message inline when sign-in fails 397ms
⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯
 FAIL  src/pages/LoginPage.test.tsx > LoginPage > shows the server message inline when sign-in fails
ApiError: Wrong email or password.
 ❯ src/pages/LoginPage.test.tsx:48:13
     46|   it('shows the server message inline when sign-in fails', async () =>…
     47|     signIn.mockImplementation(async () => {
     48|       throw new ApiError(401, 'Wrong email or password.');
       |             ^
     49|     });
     50|     setup();
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  1 failed | 3 passed (4)
```

#### `task-164.log` (diagnostic `dbg.test.tsx` run)
```text
CALLS 1 HTML <div>...<p role="alert" class="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">Wrong email or password.</p>...</div>
 ✓ src/pages/dbg.test.tsx (1 test) 1036ms
```

---

## 9. AI Provider Quota Limitation

Implementation and debugging were paused at `2026-12-12T11:44:30+03:00` because the AI provider reached its third-party usage limit. No speculative edits, database resets, or Phase 1 commits were performed.

---

## 10. Exact Command Needed to Resume Verification

1. Reproduce and debug the single failing client test:
   ```powershell
   npx vitest run --dir client src/pages/LoginPage.test.tsx
   ```
2. Run the full monorepo typecheck, tests, and client production build:
   ```powershell
   npm run typecheck; npm test; npm run build
   ```
3. Run the Playwright responsive and end-to-end verification script (with screenshots):
   ```powershell
   node C:\Users\Administrator\.gemini\antigravity\brain\e80b1686-7afd-48b4-ac66-3a3dd47eda73\scratch\verify.mjs
   ```
