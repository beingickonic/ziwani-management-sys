# Phase 4B — Product Catalogue Discovery & Architecture Audit

**Date:** 2026-12-14  
**Mode:** Discovery & Planning Only (Zero application code, schema, migration, or database changes)  
**Baseline Release:** `v1.0.0-dev` + Phase 4A (`ACCEPT`)

---

## 1. Current Architecture Findings & Reusable Patterns

### 1.1 Existing Reusable Foundations
- **Money & Currency (`shared/src/money.ts`, `shared/src/constants.ts`):**
  - `CURRENCY_CODE = 'KES'`, `CURRENCY_LABEL = 'KSh'`, `MINOR_UNITS_PER_SHILLING = 100`.
  - `formatKsh(minorUnits)` and `shillingsToMinor(shillings)` already enforce integer-only arithmetic without floating-point rounding.
- **Egg Packaging & Conversions (`server/prisma/schema.prisma`, `shared/src/eggUnits.ts`):**
  - `EggPackagingUnit` (`code`, `name`, `eggsPerUnit`, `isDefault`, `isActive`) and `convertEggsToUnit` / `convertUnitsToEggs` already exist for egg collection packaging.
- **Stock Ledger & Transactional Integrity (`feed.service.ts`, `medication.service.ts`):**
  - `FeedStockMovement` and `MedicationStockMovement` provide Ziwani's canonical ledger pattern: integer quantities, `balanceBefore` / `balanceAfter`, `idempotencyKey @unique`, `reversedMovementId @unique`, `runWithLockRetry`, atomic conditional decrements (`availableUnits >= dec`), and non-mutating balance reconciliation.
- **Withdrawal Compliance (`withdrawal.service.ts`):**
  - `checkFlockWithdrawalEligibility(flockId, 'EGG' | 'MEAT', checkDate)` provides an authoritative safety check whenever future or explicit flock-linked allocations are made.
- **Customer Portal & Navigation (`client/src/pages/HomePage.tsx`, `client/src/lib/navigation.ts`):**
  - `/home/products` (`CustomerProductsPage`) already exists as an honest unavailable placeholder for `CUSTOMER` with `Products` in `NAV_GROUPS`.

### 1.2 Gaps Identified
- **Zero Product / Pricing Models:** No `Product`, `ProductPriceHistory`, or `ProductAllocationMovement` models exist in `server/prisma/schema.prisma`.
- **No `/api/products` or `/api/catalogue` Endpoints:** Neither admin product management nor customer-facing catalogue endpoints exist yet.

---

## 2. Proposed Data Model (`server/prisma/schema.prisma`)

### 2.1 `Product`
- `id Int @id @default(autoincrement())`
- `sku String @unique` (uppercase normalized code, 2–32 chars, e.g. `EGG-TRAY-30`)
- `name String`
- `category String` (`EGGS | POULTRY | MANURE | BY_PRODUCT | OTHER`)
- `description String?`
- `imageUrl String?` (validated safe relative or HTTPS asset reference; no arbitrary file upload in 4B)
- `saleUnitLabel String` (e.g. `Tray (30 eggs)`, `Bird`, `50 kg bag`)
- `eggPackagingUnitId Int?` (optional FK to `EggPackagingUnit`, `onDelete: Restrict`)
- `baseUnitType String` (`EGG_PIECES | BIRDS | GRAMS | UNITS`)
- `baseUnitsPerSaleUnit Int` (positive integer; for egg products linked to `EggPackagingUnit`, derived/synced from `eggsPerUnit`)
- `unitPriceMinor Int` (integer KES minor units `> 0`, never floating-point)
- `availableUnits Int @default(0)` (non-negative integer saleable units currently allocated)
- `lowStockThresholdUnits Int?` (optional integer threshold for `LOW_STOCK` status)
- `isActive Boolean @default(true)`
- `isCustomerVisible Boolean @default(false)` (explicit opt-in before appearing on `/home/products`)
- `createdById Int?`, `updatedById Int?`, `createdAt DateTime`, `updatedAt DateTime`
- Indexes: `@@index([category, isActive])`, `@@index([isActive, isCustomerVisible])`

### 2.2 `ProductAllocationMovement` (Saleable Stock Ledger)
- `id Int @id @default(autoincrement())`
- `productId Int` (`onDelete: Restrict`)
- `movementType String` (`ALLOCATE_IN | DEALLOCATE_OUT | ADJUSTMENT | REVERSAL`, with future `SALE_RESERVED` / `SALE_RELEASED` in Phase 4C Orders)
- `quantityDeltaUnits Int` (non-zero integer sale units)
- `balanceBeforeUnits Int`
- `balanceAfterUnits Int`
- `movementDate DateTime`
- `sourceFlockId Int?` (optional traceability link to `Flock`, `onDelete: Restrict`)
- `idempotencyKey String? @unique`
- `reversedMovementId Int? @unique`
- `reason String?`, `notes String?`
- `recordedById Int`, `createdAt DateTime`
- Indexes: `@@index([productId, movementDate])`, `@@index([sourceFlockId])`

---

## 3. Farm Inventory vs. Saleable Inventory Integration
- **Core Rule:** Farm production inventory is **never** automatically saleable inventory.
- **Eggs:** `EggCollection` records farm production (`normalEggs`, `smallEggs`, `crackedEggs`, `damagedEggs`). To make eggs available to customers, an `ADMIN` or `MANAGER` explicitly allocates sale units (`ALLOCATE_IN`) to an egg `Product` (reusing `EggPackagingUnit.eggsPerUnit`). Future Phase 4C Orders will reserve/deduct strictly from `Product.availableUnits`, never directly from `EggCollection`.
- **Live Poultry:** A `Flock` is not retail stock; managers explicitly allocate sale-ready bird counts after verifying flock status and `MEAT` withdrawal eligibility.
- **Other Products:** Manure, dressed birds, or by-products use their own `saleUnitLabel` and `ProductAllocationMovement` ledger without forcing incompatible dimensions into one farm-feed or medication table.

---

## 4. API Contracts & Permissions

| Endpoint | Roles | Purpose |
|---|---|---|
| `GET /api/catalogue` | `CUSTOMER` (and `ADMIN`, `MANAGER`) | Returns ONLY `isActive = true && isCustomerVisible = true` products with `id`, `sku`, `name`, `category`, `description`, `imageUrl`, `saleUnitLabel`, `unitPriceMinor`, `availabilityStatus` (`IN_STOCK \| LOW_STOCK \| OUT_OF_STOCK`), and `availableUnits` (if enabled). Never exposes `AuditLog` or `sourceFlockId`. |
| `GET /api/catalogue/:id` | `CUSTOMER`, `ADMIN`, `MANAGER` | Single customer-visible active product detail (`404` if inactive or hidden). |
| `GET /api/products` | `ADMIN`, `MANAGER`, `WORKER` | Internal product directory (all statuses/visibility, search/category filters). |
| `POST /api/products` | `ADMIN`, `MANAGER` | Create product (`unitPriceMinor > 0`, unique SKU, `AuditLog`: `PRODUCT_CREATED`). |
| `PATCH /api/products/:id` | `ADMIN`, `MANAGER` | Edit metadata, price (`PRODUCT_PRICE_CHANGED`), active status, or visibility (`PRODUCT_VISIBILITY_CHANGED`). |
| `POST /api/products/:id/allocations` | `ADMIN`, `MANAGER` | Idempotent `ALLOCATE_IN` / `DEALLOCATE_OUT` / `ADJUSTMENT` inside `$transaction` with atomic conditional decrement (`availableUnits >= dec`). |
| `GET /api/products/:id/movements` | `ADMIN`, `MANAGER`, `WORKER` | Read-only allocation movement ledger. |
| `POST /api/products/movements/:id/reverse` | `ADMIN`, `MANAGER` | Append-only reversal preserving movement history. |

- `DISPATCHER` and `DRIVER` receive `403` on product management endpoints; `CUSTOMER` receives `403` on `/api/products*` and may only call `/api/catalogue*`.
- Products with movement history (or future order lines) cannot be deleted (`DELETE` not exposed; use `isActive = false`).

---

## 5. Frontend Architecture
- **Customer Catalogue (`/home/products`):** Category filter tabs, search, clean Ziwani `Panel` product cards (Pine/Paper/Amber, Public Sans), `formatKsh(unitPriceMinor)` pricing, packaging/unit label, availability `StatusDot` (`In stock` green, `Low stock` amber, `Out of stock` grey), product detail modal/view, and honest empty state when no products are published. **No cart or order placement in Phase 4B.**
- **Admin & Manager Product Management (`/products` or `/catalogue-admin` under `Sales` / `Farm` nav):** Product directory, Create/Edit Product modal (with integer KSh shilling/cent input -> `unitPriceMinor`), Visibility & Active toggle, Allocate/Adjust Stock modal, Movement History modal, and `AuditLog` history. `WORKER` has read-only access if permitted on `/products`.

---

## 6. Risks & Open Business Decisions
1. **Customer Stock Visibility:** Should `/api/catalogue` show exact `availableUnits` numbers to customers or only `In stock` / `Low stock` / `Out of stock` badges?
2. **Egg Allocation Reconciliation Cap:** Should `ALLOCATE_IN` for egg products hard-block if allocated eggs exceed `EggCollection` totals, or allow manual allocation with a reconciliation warning?
3. **Product Images:** Start with optional curated static/URL `imageUrl` field in 4B and defer local file uploads (with MIME/size/storage hardening) to a later stage.
