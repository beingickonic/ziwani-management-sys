# Phase 4A — Customer Dashboard Audit & Architecture Plan

**Date:** 2026-12-14  
**Baseline Release:** `v1.0.0-dev` (`1f80e41`)  
**Scope:** Replace `/home` placeholder with a real, secure Customer Dashboard & Portal while preserving existing farm-management modules and honest module boundaries.

---

## 1. Existing Functionality Available to `CUSTOMER`
1. **Authentication & Sessions (`/api/auth/*`, `AuthContext.tsx`):**
   - Cookie-based JWT sessions (`ziwani_session`, `HttpOnly`, `SameSite=Lax`) with HMAC-SHA256 `X-CSRF-Token`.
   - `GET /api/auth/me` returns authenticated user (`toAuthUser`: currently `id`, `email`, `fullName`, `phone`, `role`, `status`; `User` table also stores `address` and `createdAt`).
   - `POST /api/auth/register` creates `CUSTOMER` in `PENDING` status until approved by `ADMIN`.
   - `POST /api/auth/logout` revokes sessions via `User.tokenVersion` and logs `LOGOUT` to `AuditLog`.
2. **Notifications (`/api/notifications/*`, `NotificationsDrawer.tsx`):**
   - `GET /api/notifications` returns `{ items, unreadCount }` strictly scoped to `req.auth!.user.id`.
   - `PATCH /api/notifications/:id/read` enforces `userId` ownership (`notifications.service.ts`).
   - `POST /api/notifications/read-all` marks all notifications read for `req.auth!.user.id`.
3. **App Shell & Role Guards (`AppLayout.tsx`, `Sidebar.tsx`, `BottomBar.tsx`, `RouteGuards.tsx`, `navigation.ts`):**
   - `CUSTOMER` is restricted to `/home` (and sub-routes under `/home/*`), blocked from `/today`, `/houses`, `/flocks`, `/eggs`, `/feed`, `/health`, `/users`, `/driver`, and all internal APIs (`403`).

---

## 2. Missing Backend Functionality
1. **Customer Profile Self-Service & Password Change:**
   - No `PATCH /api/auth/profile` endpoint exists yet for a customer (or user) to update `fullName`, `phone`, or `address`.
   - No `POST /api/auth/change-password` endpoint exists yet for self-service password rotation with current-password verification and `tokenVersion` session revocation.
   - `AuthUser` (`shared/src/types.ts`) omits `address` and `createdAt` even though both exist on the `User` Prisma model.
2. **Products & Pricing Catalogue:** No customer-facing product catalogue, unit pricing, or stock-for-sale model exists (`EggPackagingUnit` is internal egg-collection packaging only).
3. **Orders, Invoices, Payments & Deliveries:** No `Order`, `OrderItem`, `Invoice`, `Payment`, or `Delivery` models or APIs exist in `server/prisma/schema.prisma`.

---

## 3. Customer Data Access Boundaries
- Every customer endpoint must use `requireAuth` and derive ownership strictly from `req.auth!.user.id` — never from a client-supplied `userId` or `customerId`.
- `PATCH /api/auth/profile` must strictly whitelist `{ fullName, phone, address }` via Zod and ignore/reject `role`, `status`, `email`, `passwordHash`, `tokenVersion`, or `id`.
- `CUSTOMER` must never see `AuditLog` entries, internal `House`/`Flock`/`Egg`/`Feed`/`Health` records, or other customers' profiles or notifications.

---

## 4. Recommended Customer Dashboard Architecture
- **Customer Portal Routes under `/home` (`RequireRole roles={['CUSTOMER']}`):**
  - `/home` — **Customer Home:** Personalized welcome, account status (`ACTIVE`), profile summary, unread notification count + recent notifications, quick-access links, and honest status cards for upcoming Orders/Deliveries modules.
  - `/home/products` — **Products & Services:** Honest unavailable/coming-soon state explaining that customer-facing product catalogue and pricing are not yet enabled (no invented products or prices).
  - `/home/orders` — **My Orders:** Honest unavailable/coming-soon state documenting future order placement/history once the Orders module is built (no fake orders).
  - `/home/deliveries` — **Deliveries:** Honest unavailable/coming-soon state (no fake tracking numbers or delivery dates).
  - `/home/notifications` — **Notifications:** Full live notification inbox backed by `/api/notifications`, with mark-read / mark-all-read, loading, error/retry, and empty states.
  - `/home/account` — **My Account:** Live customer profile view & edit form (`PATCH /api/auth/profile`) + self-service password change (`POST /api/auth/change-password`) with `tokenVersion` rotation.
  - `/home/support` — **Help & Support:** Farm location (`Meru, Kenya`), configured `siteConfig` contact info if set via env (never fabricated placeholders), and account guidance.
- **Navigation (`client/src/lib/navigation.ts`):** Update `CUSTOMER` nav items to expose `Home`, `Products`, `My Orders`, `Deliveries`, `Notifications`, `My Account`, `Help & Support` (plus existing `Sign out` in `Sidebar`), and mobile bottom tabs (`Home`, `Notifications`, `My Account` + `More` sheet).

---

## 5. Implementation Stages & Risks
1. **Backend & Shared:** Extend `AuthUser` (`address`, `createdAt`), add `updateProfileSchema` & `changePasswordSchema`, implement `PATCH /api/auth/profile` & `POST /api/auth/change-password` with audit logging and session revocation.
2. **Frontend:** Build `CustomerHomePage`, `CustomerAccountPage`, `CustomerNotificationsPage`, `CustomerPortalUnavailablePage` (for Products/Orders/Deliveries), and `CustomerSupportPage`, wired into `App.tsx` and `navigation.ts`.
3. **Verification:** Server + client tests (including cross-customer isolation & `403` internal-module checks), Playwright E2E across `1440`, `1024`, `768`, `390`, `360` px, and `dev.db` preservation check.
- **Key Risk:** Accidentally leaking internal fields or allowing privilege escalation on profile update -> **Mitigation:** strict Zod schema + `req.auth!.user.id` scoping + explicit tests.
