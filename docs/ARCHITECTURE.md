# Ziwani Management: Architecture (Phase 0)

Status: **design only**. Nothing below is implemented yet.

## 1. Overview
One web app, one API, one database, shared validation. Android and iOS come later by wrapping the same web app with Capacitor.

```
Browser / future Capacitor shell
        |  HTTPS, JSON, cookie (web) / secure-storage token (native)
   client (React 19 + TS + Vite + Tailwind)
        |  /api  (Vite proxy in dev)
   server (Express + TS)  routes -> services -> Prisma
        |
   SQLite (dev)  ->  PostgreSQL (production)
```

## 2. Monorepo layout (npm workspaces)
```
client/    React app (features/*, components, layouts, pages, services, hooks, lib, types, styles)
server/    Express API (config, middleware, modules, routes, services, utils, validators) + prisma/
shared/    Zod schemas, TS types and constants used by both sides (roles, statuses, units)
docs/      architecture, design, phases, testing, deployment
mobile/    Capacitor config (added in Phase 8 only)
```
Workspaces: `client`, `server`, `shared`. `shared` is plain TypeScript, consumed by path alias (no build step at first).

## 3. Decisions
| # | Decision | Reason |
|---|---|---|
| 1 | React 19, TS strict, Vite | Per brief. Fast dev, simple build. |
| 2 | **Tailwind 3.4** (not 4) | The Stitch config is a v3 `theme.extend` and ports as-is. This was the earlier approved choice. The new brief says only "Tailwind CSS". |
| 3 | React Router, TanStack Query, React Hook Form + Zod, lucide-react | Per brief. No component library. |
| 4 | Express + modular layers: route -> controller -> service -> Prisma | Business logic lives only in services. |
| 5 | Prisma with SQLite, **migrations** (`prisma migrate`) | Brief asks for real migrations. Run only on new or backed-up DBs. |
| 6 | PostgreSQL-ready data layer | No raw SQL, no SQLite-only features in services. Money stored as integer minor units (cents of KES) or Decimal at the Postgres move, never Float. Status/role as validated strings in SQLite (no native enums), centralised in `shared/constants`. |
| 7 | Auth: JWT in **httpOnly, Secure, SameSite=Lax** cookie for web; same JWT accepted as `Authorization: Bearer` for native | One token format, two transports. Native storage uses Capacitor secure storage later. |
| 8 | CSRF: double-submit token header on state-changing cookie requests; Bearer requests exempt | Required by cookie auth. |
| 9 | Session invalidation: `tokenVersion` on User, bumped on logout-all/password reset/disable | Allows real logout and revocation with stateless JWT. |
| 10 | bcrypt via **bcryptjs** | Pure JS, no native build on Windows. Same hash format. |
| 11 | Lockout: 5 failures, configurable duration (`LOGIN_LOCK_MINUTES`, default 15) | Per brief. |
| 12 | Rate limiting: `express-rate-limit` on auth routes | Per brief. |
| 13 | RBAC: `requireAuth`, `requireRole`, plus per-resource ownership checks in services | Deny by default. Customers and drivers see only their own records. |
| 14 | Zod validation on every request; central error handler returns `{ error }` | |
| 15 | Audit log append-only; financial records never deleted, reversed by explicit entries | |
| 16 | Tests: Vitest + Supertest (server), Vitest + Testing Library (client), Playwright E2E later | Separate test SQLite file, never dev DB. |
| 17 | API access only through `client/src/services` (one fetch wrapper, base URL from env) | Capacitor-ready, no `window` assumptions in logic. |
| 18 | Platform abstractions (`lib/platform`): storage, camera, file picker, push | Web implementation now, Capacitor later. |
| 19 | Offline-ready: all reads via TanStack Query with a persistable cache | Sync queue designed in Phase 8, not built earlier. |

## 4. Roles and landing routes
ADMIN, MANAGER, WORKER (staff Today layout); DISPATCHER (`/orders`); DRIVER (`/driver`); CUSTOMER (`/home`). Permissions are enforced on the server first. The client only hides navigation.

Customer lifecycle: REGISTERED -> PENDING -> APPROVED or REJECTED. Account status (PENDING, ACTIVE, DISABLED, REJECTED) is authoritative for sign-in.

## 5. Design system
Public Sans. Tokens ported from the landing export and reconciled in [design/LANDING_INSPECTION.md](design/LANDING_INSPECTION.md). Flat bordered panels, no shadows or gradients, sentence case, status as dot plus text, visible focus rings, `prefers-reduced-motion` respected. Currency shown as "KES" per the latest brief, via `Intl.NumberFormat('en-KE')`. Dates DD/MM/YYYY, timezone Africa/Nairobi.

## 6. Data model plan (Phase 1 implements only identity)
Domains A-G from the brief. Phase 1: User, LoginAttempt, AuditLog, Notification (minimal), customer approval fields. The remaining models are added in the phase that uses them. The "previous 29-model schema" is **not available** in the workspace, so it cannot be reconstructed from documentation; the schema will be derived from the domain inventory instead.

## 7. Security baseline
Hashed passwords, input validation, parameterised queries via Prisma, helmet, CORS limited to `CLIENT_ORIGIN`, no secrets in repo, secrets only from env, no tokens or passwords in logs, seed admin from env and never hard-coded.

## 8. Future PostgreSQL migration
Swap datasource provider and `DATABASE_URL`, regenerate a baseline migration, convert money columns to Decimal, move status strings to enums if desired, run data copy script. Keep DB-specific code out of services.

## 9. Future Capacitor
App id `com.ziwani.management` (Android), `ke.co.ziwani.management` (iOS). `mobile/` holds config. Requires `VITE_API_URL` absolute URL, CORS/cookie review (native shells use Bearer), and macOS + Xcode for iOS.

## 10. Unresolved questions
1. `today.html` not supplied. The Today dashboard will use the farm record book direction.
2. The 29-model schema documentation is not in the workspace.
3. `field` green: landing #2D8A4E vs earlier #5E8C61.
4. Money storage: integer cents vs Decimal, to decide in Phase 4. Needs owner input on VAT/rounding.
5. Real farm contact details, house count, flock types and photos.
6. Units for eggs (trays of 30? pieces) and feed (kg only per brief).
7. Which Tailwind major version is wanted. v3.4 proposed.
8. Earlier prompt said "KSh", the latest says KES. Following KES.
9. Node 25 is installed, which is a non-LTS release. Node 22 LTS is recommended for production tooling compatibility.
