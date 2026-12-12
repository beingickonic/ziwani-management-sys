# Ziwani Management — Phase 1 Acceptance Report

**Date:** 2026-12-12  
**Node.js / npm:** `v26.15.0` / `11.21.3` (`.node-version` and `.nvmrc` set to `26.15.0`)  
**Git Branch / Baseline:** `main`, baseline commit `48f2504` preserved (no Phase 1 commit created yet).

---

## 1. Automated Test Results (`npm test`, `npm run typecheck`, `npm run build`)

- **`npm test` (61/61 passed, 0 failed):**
  - `@ziwani/shared`: 1 file, **5/5 passed** (`src/money.test.ts`).
  - `@ziwani/server`: 2 files, **38/38 passed** (`tests/users.test.ts` 21/21, `tests/auth.test.ts` 17/17) against isolated `server/prisma/test.db`.
  - `@ziwani/client`: 4 files, **18/18 passed** (`src/lib/mockToday.test.ts` 4/4, `src/lib/navigation.test.ts` 5/5, `src/components/components.test.tsx` 5/5, `src/pages/LoginPage.test.tsx` 4/4).
- **`npm run typecheck`:** Passed with **0 TypeScript errors** across `shared`, `server`, and `client`.
- **`npm run build`:** Passed (`tsc -p tsconfig.json && vite build` in `5.76s`; 2327 modules transformed; emitted `dist/index.html`, `dist/assets/index-uxdjY8_o.css`, `dist/assets/index-NQhNDWXI.js`).

---

## 2. Browser E2E Results

Executed in headless Google Chrome via `playwright-core` against an isolated SQLite database (`server/prisma/screens.db`, deleted after the run; `dev.db` untouched and backed up):

- **Total browser checks:** **81 passed, 0 failed** (full JSON log saved at `docs/qa/phase-1/results.json`).
- **Public landing page (`/`):**
  - Loads with 0 uncaught page/console errors and 0 broken images (`broken: 0`).
  - Contains no unverified placeholder phone (`+254 700 000 000`), email (`orders@ziwanifarm.co.ke`), or `[number]` house count.
  - `#features` anchor, `Sign in` (`/login`), and `Create customer account` (`/register`) links navigate as expected.
  - Mobile menu opens and closes cleanly via `Open menu` / `Close menu`.
- **Today dashboard (`/today`):**
  - Clearly displays the `Demonstration data. These figures are examples and are not Ziwani Poultry Farm records.` banner.
  - Attention count (`5 things need attention today`) is computed from the list; broiler row `BRO-11C` shows `Record weight` (opening the weight dialog) rather than `Record eggs`.
  - `Record eggs` modal validates non-negative whole numbers, closes on valid submission, and shows toast `Eggs saved`. `Escape` closes open dialogs.

---

## 3. Authentication Results

Verified end-to-end in the browser and via server integration tests:

- Empty fields and invalid email formats show inline validation errors without submitting.
- Wrong password shows inline `Wrong email or password.` (`401`).
- Five consecutive failed login attempts lock the account (`423`) and display the unlock time (`Africa/Nairobi`).
- Customer registration (`/register`) creates a `CUSTOMER` account in `PENDING` status and shows `Registered. An admin will approve your account shortly.`.
- Pending customers are blocked from signing in (`403`, waiting-for-approval message) and redirected away from `/today` to `/login`.
- Admin approval in `/users` (`Customers waiting for approval`) activates the customer account, allowing sign-in and landing on `/home`.
- Admin password reset (`POST /api/users/:id/reset-password`) increments `tokenVersion`, immediately invalidating the user's active session (`GET /api/auth/me` returns `401`) and clearing any active lockout.
- Logout (`Sign out`) revokes the session on the server (`401` on subsequent `/api/auth/me`), redirects `/today` to `/login`, and leaves `localStorage` and `sessionStorage` empty (`{}`).

---

## 4. RBAC Results

Verified across all 6 roles in the browser (UI route guards) and against the live Express API:

| Role | Expected Home | Observed Home | Protected Route Redirect Tested | Server API `GET /api/users/pending-customers` |
|---|---|---|---|---|
| `ADMIN` | `/today` | `/today` | — | `200 OK` |
| `MANAGER` | `/today` | `/today` | `/users` → `/today` | `403 Forbidden` |
| `WORKER` | `/today` | `/today` | `/finance` → `/today` | `403 Forbidden` |
| `DISPATCHER` | `/orders` | `/orders` | `/today` → `/orders` | `403 Forbidden` |
| `DRIVER` | `/driver` | `/driver` | `/today` → `/driver` | `403 Forbidden` |
| `CUSTOMER` | `/home` | `/home` | `/today` → `/home` | `403 Forbidden` |

No discrepancies between the approved role matrix and observed server/client behaviour.

---

## 5. Responsive Test Results

Tested at **`1440px`**, **`1024px`**, **`768px`**, **`390px`**, and **`360px`**:

- **Horizontal overflow:** `scrollWidth <= innerWidth` passed on `/`, `/today`, `/users`, `/login`, and `/register` at all 5 widths (`25/25` checks passed).
- **Navigation chrome:** Desktop sidebar shown and mobile bottom bar hidden at `1440px` and `1024px`; sidebar hidden and bottom bar shown at `768px`, `390px`, and `360px`. `More` bottom sheet opens and closes cleanly at `390px`.
- **Dialogs:** `Record eggs` modal verified within viewport bounds at both `1440x900` and `390x844`.
- **Visual fixes applied after screenshot inspection:**
  - Increased `BarChart` left margin (`52` → `62`) so `KSh 60k` Y-axis labels are not clipped, and thinned `BarChart` X-axis labels on narrow viewports.
  - Adjusted `LineChart` right margin (`12` → `20`) and label thinning so the final `12/12` X-axis label renders without clipping or overlap.
  - Added an inline SVG favicon in `client/index.html` to eliminate `/favicon.ico` `404` console errors.

---

## 6. Screenshot Evidence Index (`docs/qa/phase-1/`)

| File | Page / State | Viewport | Result |
|---|---|---|---|
| `landing-1440.png` | Public landing page | 1440px (full page) | Pass |
| `landing-390.png` | Public landing page | 390px (full page) | Pass |
| `landing-menu-390.png` | Landing mobile menu open | 390x844 | Pass |
| `login-1440.png` | Login page | 1440px | Pass |
| `login-error-1440.png` | Login inline wrong-password error | 1440x900 | Pass |
| `login-locked-1440.png` | Login 5-attempt lockout message | 1440x900 | Pass |
| `login-390.png` | Login page (mobile strip) | 390px | Pass |
| `register-1440.png` | Customer registration form | 1440px | Pass |
| `register-success-1440.png` | Registration pending confirmation | 1440x900 | Pass |
| `register-390.png` | Customer registration form | 390px | Pass |
| `today-1440.png` | Today dashboard (admin, demo data) | 1440px (full page) | Pass |
| `today-1024.png` | Today dashboard (laptop/tablet landscape) | 1024px (full page) | Pass |
| `today-768.png` | Today dashboard (tablet, bottom bar) | 768px (full page) | Pass |
| `today-390.png` | Today dashboard (mobile stacked table) | 390px (full page) | Pass |
| `today-360.png` | Today dashboard (small mobile) | 360px (full page) | Pass |
| `record-eggs-modal-1440.png` | Record eggs modal | 1440x900 | Pass |
| `record-eggs-modal-390.png` | Record eggs modal | 390x844 | Pass |
| `users-approvals-1440.png` | Pending customer approvals table | 1440x900 | Pass |
| `more-sheet-390.png` | Mobile `More` navigation sheet | 390x844 | Pass |
| `customer-home-390.png` | Customer `/home` placeholder | 390x844 | Pass |
| `driver-390.png` | Driver `/driver` placeholder | 390x844 | Pass |
| `dispatcher-orders-1440.png` | Dispatcher `/orders` placeholder | 1440x900 | Pass |

---

## 7. Database and Migration Verification

- `npx prisma validate` passed (`The schema at prisma\schema.prisma is valid`).
- `npx prisma migrate status` confirmed 1 migration (`20261212014632_init`) and `Database schema is up to date!`.
- `server/prisma/dev.db` was backed up before testing and was not reset or deleted.

---

## 8. Git and Security Review

- Baseline commit `48f2504` is intact on `main`. No Phase 1 commit has been created yet.
- `git status --short` contains no `.env` files, no `*.db` / `*.db-journal` files, no `node_modules/`, and no `dist/` build artifacts (all properly excluded by `.gitignore`).
- Stray `26.15.0` file at root was removed and `.node-version` (`26.15.0`) created cleanly.
- No secrets, passwords, or tokens are hardcoded or stored in `localStorage`/`sessionStorage`.

---

## 9. Known Issues and Limitations

- **Module placeholders:** Farm operations (`Flocks and houses`, `Eggs`, `Feed`, `Health`), `Finance`, `Suppliers`, `Customers`, `Orders`, `Deliveries`, `Reports`, `/home`, and `/driver` are intentional Phase 1 placeholders (`"This module is not built yet."`).
- **Today dashboard data:** Uses clearly labelled demonstration data (`client/src/lib/mockToday.ts`) until Phase 2–4 endpoints are built.
- **Landing page photos & contact details:** Uses `PhotoPlaceholder` until real farm photography and verified contact details (`VITE_CONTACT_PHONE`, `VITE_CONTACT_EMAIL`) are supplied.
- **Non-blocking warnings:** React Router v6 future-flag warnings in `LoginPage.test.tsx` and Rolldown `PLUGIN_TIMINGS` note during `vite build`.

---

## 10. Final Phase 1 Acceptance Recommendation

**PASS — Ready for Phase 1 approval.** All automated tests (`61/61`), TypeScript checks (`0` errors), production build, Prisma schema/migrations, browser E2E, authentication, 6-role RBAC, and responsive checks (`1440px`–`360px`, `81/81` checks) passed.

**Recommended next step:** Review this report and approve creating the Phase 1 commit before beginning Phase 2.
