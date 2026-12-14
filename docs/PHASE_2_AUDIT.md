# Ziwani Management — Phase 2 Discovery & Architecture Audit

**Date:** 2026-12-12  
**Branch / Commit:** `main` @ `8115112` (`feat(admin): implement live admin dashboard, user management, audit logs, and notifications`)  
**Status:** Discovery and planning only. Zero Phase 2 code or migrations written.

---

## 1. Repository and Architecture Findings

- **Monorepo Layout:** npm workspaces (`shared`, `server`, `client`) under Node.js `26.15.0` LTS (`.node-version`, `.nvmrc`).
- **Backend (`server/`):** Express 5 + TypeScript (`tsx`) with clean separation: `routes/` → `services/` → `prisma` (`server/src/lib/prisma.ts`), Zod validation via `@ziwani/shared`, central `errorHandler.ts` + `httpError.ts`, `asyncHandler.ts`, and `audit.service.ts`.
- **Auth & RBAC (`server/src/middleware/auth.ts`):**
  - `requireAuth` validates the `ziwani_session` HTTP-only cookie (or `Bearer` token), checks `User.status === 'ACTIVE'` and `User.tokenVersion` against the DB on every request, and enforces `X-CSRF-Token` on state-changing cookie requests.
  - `requireRole(...roles)` enforces server-side RBAC (`ADMIN`, `MANAGER`, `WORKER`, `DISPATCHER`, `DRIVER`, `CUSTOMER`).
- **Frontend (`client/`):** React 19 + Vite 8 + Tailwind CSS 3.4 + React Router v6 + TanStack Query v5 + React Hook Form + Zod.
  - Approved Ziwani design tokens: Pine `#1F4D3A`, Paper `#F6F4EE`, Grain Amber `#E8A317`, Field `#5E8C61`, `Public Sans`, `tabular-nums`, flat bordered panels (`rounded-panel`, `border-border`).
  - Reusable UI primitives ready in `client/src/components/`: `Button`, `IconButton`, `TextField`, `SelectField`, `StatusDot`, `Panel`, `PageHeader`, `DataTable` (responsive table → mobile stacked list), `Modal`, `Drawer`, `EmptyState`, `Toast`, `LineChart`, `BarChart`.
  - Navigation (`client/src/lib/navigation.ts`) already exposes `Flocks and houses` (`/flocks`) to `ADMIN`, `MANAGER`, and `WORKER` (`PlaceholderPage` today).
- **Test Infrastructure:** Vitest + Supertest (`server/tests/helpers.ts` using isolated `server/prisma/test.db` via `globalSetup.ts` + `prisma migrate deploy`) and Vitest + Testing Library (`client/src/**/*.test.ts(x)`). Existing baseline: **80/80** automated tests + **23/23** Admin Dashboard browser checks passing.

---

## 2. Existing Database Model Analysis (`server/prisma/schema.prisma`)

- **Current Models (4):** `User`, `LoginAttempt`, `AuditLog`, `Notification`.
- **Conventions to Preserve:**
  - Integer auto-increment primary keys (`Int @id @default(autoincrement())`).
  - `String` columns for status/type/role fields (SQLite has no native enums), with canonical allowed values defined in `@ziwani/shared` and validated with Zod—keeping the schema directly portable to PostgreSQL.
  - `AuditLog` (`userId`, `action`, `entity`, `entityId`, `detail`, `ipAddress`, `createdAt`) is append-only and ready to record house and flock mutations.
  - No `House`, `Flock`, `Supplier`, `EggCollection`, `Feed`, `Health`, or `Finance` models exist yet.
- **Dashboard Integration Points:**
  - `server/src/services/dashboard.service.ts` currently returns `pendingModules: { houses: null, flocks: null, ... }`. Phase 2 will wire live `houses` and `flocks` counts/occupancy into `GET /api/dashboard/admin` without fabricating unbuilt `eggs`/`feed`/`health`/`finance` figures.

---

## 3. Proposed House and Flock Database Design (PostgreSQL-Ready)

### `House`
| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `Int` | PK, autoincrement |
| `code` | `String` | `@unique` (e.g. `LAY-01A`; trimmed uppercase canonical code) |
| `name` | `String` | Human-readable house name |
| `description` | `String?` | Optional notes |
| `section` | `String?` | Farm location / block / section |
| `houseType` | `String` | `LAYER \| BROILER \| KIENYEJI \| GROWER \| GENERAL` |
| `capacity` | `Int` | Maximum bird capacity (`> 0`) |
| `status` | `String` | `ACTIVE \| INACTIVE \| MAINTENANCE` (default `ACTIVE`) |
| `createdById` | `Int?` | FK → `User.id` |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | `@updatedAt` |

*Indexes:* `@@index([status])`, `@@index([houseType])`.

### `Flock`
| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `Int` | PK, autoincrement |
| `reference` | `String` | `@unique` (e.g. `FLK-2026-001`) |
| `name` | `String` | Flock name or label |
| `poultryType` | `String` | `LAYER \| BROILER \| KIENYEJI \| OTHER` (extensible) |
| `breed` | `String?` | e.g. ISA Brown, Cobb 500, Kari Improved |
| `purpose` | `String?` | `EGG_PRODUCTION \| MEAT \| DUAL_PURPOSE \| BREEDING \| OTHER` |
| `initialPopulation` | `Int` | `> 0` at creation, immutable after placement |
| `currentPopulation` | `Int` | `>= 0`, updated only inside transactional lifecycle operations |
| `arrivalDate` | `DateTime` | Placement / arrival date |
| `sourceName` | `String?` | Hatchery / supplier name (optional `supplierId` FK added in Phase 4) |
| `houseId` | `Int?` | FK → `House.id` (required while `ACTIVE` if placed; cleared or retained as historical reference on closure) |
| `status` | `String` | `ACTIVE \| COMPLETED \| CULLED \| ARCHIVED` (default `ACTIVE`) |
| `closedAt` | `DateTime?` | Set when flock is closed |
| `notes` | `String?` | Optional |
| `createdById` | `Int?` | FK → `User.id` |
| `createdAt` | `DateTime` | Default `now()` |
| `updatedAt` | `DateTime` | `@updatedAt` |

*Indexes:* `@@index([status])`, `@@index([houseId, status])`, `@@index([poultryType])`.

### `FlockEvent` (Immutable Lifecycle & Population Ledger)
| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `Int` | PK, autoincrement |
| `flockId` | `Int` | FK → `Flock.id` |
| `eventType` | `String` | `PLACEMENT \| HOUSE_ASSIGN \| HOUSE_TRANSFER \| ADDITION \| MORTALITY \| BIRD_TRANSFER_OUT \| BIRD_TRANSFER_IN \| CLOSURE` |
| `quantityDelta` | `Int` | Positive (`+`), negative (`-`), or `0` (house move / closure) |
| `populationBefore` | `Int` | Snapshot before event |
| `populationAfter` | `Int` | Snapshot after event (`>= 0`) |
| `fromHouseId` | `Int?` | FK → `House.id` |
| `toHouseId` | `Int?` | FK → `House.id` |
| `eventDate` | `DateTime` | Operational date of event |
| `reason` | `String?` | Cause of mortality, transfer reason, or closure note |
| `notes` | `String?` | Additional context |
| `recordedById` | `Int` | FK → `User.id` |
| `createdAt` | `DateTime` | Default `now()` |

*Indexes:* `@@index([flockId, eventDate])`, `@@index([eventType, createdAt])`, `@@index([toHouseId])`.

---

## 4. Proposed Role-Permission Matrix

| Capability | ADMIN | MANAGER | WORKER | DISPATCHER | DRIVER | CUSTOMER |
|---|---|---|---|---|---|---|
| View operational dashboard (`/api/flocks/overview`) | Allow | Allow | Allow (read) | 403 | 403 | 403 |
| View houses & house details | Allow | Allow | Allow | 403 | 403 | 403 |
| Create / edit / deactivate / reactivate houses | Allow | Allow | **403** | 403 | 403 | 403 |
| View flocks & flock lifecycle history | Allow | Allow | Allow | 403 | 403 | 403 |
| Create flock / assign / transfer house / add birds / close flock | Allow | Allow | **403** | 403 | 403 | 403 |
| Record mortality event on active flock | Allow | Allow | **Allow*** | 403 | 403 | 403 |

*\*Assumption to confirm before Phase 2D:* `WORKER` can record daily mortality events on active flocks, while structural changes (creating/deactivating houses, creating/transferring/closing flocks) require `ADMIN` or `MANAGER`.

---

## 5. Risks, Dependencies & Unresolved Farm-Specific Decisions

1. **Dependencies on Future Phases:** `sourceName` is stored as text in Phase 2 and will link to `Supplier` in Phase 4; `EggCollection`, `FeedConsumption`, and `Vaccination` (Phases 3–4) will reference `House.id` and `Flock.id`.
2. **Unresolved Farm Decisions (Confirm Before Phase 2A/2D):**
   - Exact house codes, sections, and capacities in use at Ziwani Poultry Farm (no sample houses should be seeded into production `dev.db` as real data).
   - Whether a flock **must** be assigned to an `ACTIVE` house at creation, or can be created unassigned and placed later.
   - Whether `WORKER` should be restricted to recording mortality only on houses assigned to them (requires a `HouseAssignment` join table if per-house worker scoping is needed) or any active house.
   - Whether transferring birds between two flocks (`BIRD_TRANSFER_OUT` / `BIRD_TRANSFER_IN`) is needed in Phase 2 or only whole-flock house transfers (`HOUSE_TRANSFER`).
