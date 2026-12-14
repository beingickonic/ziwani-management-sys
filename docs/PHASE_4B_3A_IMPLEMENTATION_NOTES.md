# Phase 4B.3A Implementation Notes — Internal Product Management UI

**Date:** 2026-12-14  
**Scope:** Frontend implementation only (`client/`), consuming the accepted Phase 4B.2 backend APIs without modifying backend routes, services, Prisma models, or `server/prisma/dev.db`.

---

## 1. Exact Consumed API Contracts

### Internal Product Management (`/api/products`)
| Endpoint | Method | Roles | Request / Query | Response Shape |
|---|---|---|---|---|
| `/api/products` | `GET` | `ADMIN`, `MANAGER`, `WORKER` | `ProductListQuery` (`search`, `category`, `isActive`, `isCustomerVisible`) | `{ products: ProductItem[] }` |
| `/api/products/summary` | `GET` | `ADMIN`, `MANAGER`, `WORKER` | — | `ProductStockSummary` |
| `/api/products/:id` | `GET` | `ADMIN`, `MANAGER`, `WORKER` | — | `{ product: ProductItem }` |
| `/api/products` | `POST` | `ADMIN`, `MANAGER` | `CreateProductInput` (`unitPriceMinor` integer minor units) | `{ product: ProductItem }` (`201`) |
| `/api/products/:id` | `PATCH` | `ADMIN`, `MANAGER` | `UpdateProductInput` (excludes `availableUnits`) | `{ product: ProductItem }` (`200`) |
| `/api/products/:id/movements` | `GET` | `ADMIN`, `MANAGER`, `WORKER` | `ProductMovementListQuery` (`page`, `pageSize`) | `PaginatedResult<ProductAllocationMovementItem>` |
| `/api/products/:id/allocations` | `POST` | `ADMIN`, `MANAGER` | `AllocateProductStockInput` (`ALLOCATE_IN` \| `DEALLOCATE_OUT`, `idempotencyKey`, `eggCollectionAllocations?`, `sourceFlockId?`) | `{ movement: ProductAllocationMovementItem, deduplicated: boolean }` (`201` \| `200`) |
| `/api/products/:id/adjustments` | `POST` | `ADMIN`, `MANAGER` | `AdjustProductStockInput` (`quantityDeltaUnits`, `idempotencyKey`, `reason`) | `{ movement: ProductAllocationMovementItem, deduplicated: boolean }` (`201` \| `200`) |
| `/api/products/movements/:id/reverse` | `POST` | `ADMIN`, `MANAGER` | `ReverseProductMovementInput` (`idempotencyKey`, `reason`, `notes?`) | `{ movement: ProductAllocationMovementItem, deduplicated: boolean }` (`201` \| `200`) |
| `/api/products/reconcile` | `POST` | `ADMIN` only | `{}` | `ProductReconciliationReport` (`200`) |

### Supporting Read-Only Farm Endpoints Used in Dropdowns
- `GET /api/eggs/packaging` -> `{ units: EggPackagingUnitItem[] }` (used in Create Product for `EGGS` products; never assumes 30 eggs/tray).
- `GET /api/eggs/collections?page=1&pageSize=50` -> `PaginatedResult<EggCollectionItem>` (used in Allocate Stock for `EGGS` products).
  - **Backend Contract Note:** `EggCollectionItem` exposes `normalEggs` and `smallEggs` (`eligibleEggs = normalEggs + smallEggs`), not remaining unallocated eggs. The UI displays `normalEggs + smallEggs` as total eligible eggs and relies on the backend's transactional check (`409 Conflict`) to report exact remaining unallocated eggs if partially/fully allocated.
- `GET /api/flocks?status=ACTIVE&pageSize=100` -> `PaginatedResult<FlockItem>` (used for optional `sourceFlockId` linkage on `POULTRY` allocations).

---

## 2. Navigation & Role Architecture

- **Sidebar Navigation (`client/src/lib/navigation.ts`):**
  - Added `{ label: 'Products', to: '/products', icon: Package, roles: OFFICE }` under the `Sales` group (`ADMIN`, `MANAGER`), preserving `WORKER` navigation isolation (`['Today', 'Houses', 'Flocks', 'Eggs', 'Feed', 'Health']`).
- **Routes (`client/src/app/App.tsx`):**
  - `/products` (`ProductsPage`) and `/products/:id` (`ProductDetailPage`) wrapped in `<RequireRole roles={['ADMIN', 'MANAGER', 'WORKER']} />`.
  - `ADMIN` & `MANAGER`: Full product management (Create, Edit, Activate/Deactivate, Publish/Unpublish, Allocate, Deallocate, Adjust, Reverse). Only `ADMIN` sees and can run `POST /api/products/reconcile`.
  - `WORKER`: Read-only access to `/products` and `/products/:id` (views products, stock balances, and movement history; no create/edit/stock/reconcile controls rendered; backend enforces `403` on mutations).
  - `CUSTOMER`, `DISPATCHER`, `DRIVER`: Redirected to `ROLE_HOME` by `RequireRole`; backend enforces `403` on `/api/products*`.

---

## 3. Money, Stock & Idempotency Rules

- **Money:** User enters KSh price in shillings and optional cents (validated string -> integer `unitPriceMinor` via exact integer string parsing, never floating-point multiplication). Displayed via `formatKsh(unitPriceMinor)`.
- **Stock:** `availableUnits` is never editable in `EditProductModal`. All stock changes use `ALLOCATE_IN`, `DEALLOCATE_OUT`, `ADJUSTMENT`, or `REVERSAL` with client-generated UUID/timestamp `idempotencyKey` per submission attempt to prevent duplicate submissions.
- **Availability Filter:** Filtered client-side on the complete `GET /api/products` list (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`), while `search`, `category`, `isActive`, and `isCustomerVisible` are passed to `GET /api/products`. Movement history pagination uses `GET /api/products/:id/movements?page=&pageSize=`.
