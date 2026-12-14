# Phase 4B — Product Catalogue Implementation Plan

**Prerequisite:** Phase 4B Discovery & Audit (`docs/PHASE_4B_PRODUCT_CATALOGUE_AUDIT.md`)  
**Status:** Proposed — awaiting explicit approval and resolution of open business decisions before Phase 4B.1.

---

## Stage 4B.1 — Database Foundation & Shared Validation (Complete)
- Add `PRODUCT_CATEGORIES`, `PRODUCT_BASE_UNIT_TYPES`, `PRODUCT_MOVEMENT_TYPES`, `PRODUCT_AVAILABILITY_STATUSES` to `shared/src/constants.ts`.
- Add `ProductItem`, `CustomerCatalogueItem`, `ProductAllocationMovementItem`, and query/input types to `shared/src/types.ts`.
- Add Zod schemas (`createProductSchema`, `updateProductSchema`, `allocateProductStockSchema`, `reverseProductMovementSchema`, `productListQuerySchema`, `catalogueQuerySchema`) in `shared/src/validators.ts`.
- Add `Product` and `ProductAllocationMovement` models to `server/prisma/schema.prisma` via additive migration (`dev.db` backed up first).
- **Gate:** `prisma validate`, `prisma migrate status`, `npm test`, `npm run typecheck`.

## Stage 4B.2 — Backend Services, Ledger & RBAC APIs (Complete)
- Implement `server/src/services/product.service.ts` (SKU normalization, `EggPackagingUnit` linking, transactional `allocateProductStock` with `idempotencyKey` and atomic conditional decrement, `reverseProductMovement`, non-mutating `reconcileProductBalances`, and `AuditLog` entries).
- Implement `server/src/routes/products.routes.ts` (`/api/products*` for `ADMIN`/`MANAGER`/`WORKER`) and `/api/catalogue*` (`CUSTOMER`, `ADMIN`, `MANAGER`, returning active + customer-visible items only).
- Add comprehensive backend unit/integration tests (`server/tests/products.test.ts`: 6-role RBAC, price validation, hidden/inactive product filtering, concurrent allocation/deallocation safety, idempotency, reversals, and zero-deletion protection).
- **Gate:** `npm test`, `npm run typecheck`, `npm run build`.

## Stage 4B.3A — Internal Product Management Frontend (Complete)
- **Internal (`/products`, `/products/:id`):** Product directory (`ProductsPage`), Create/Edit modals (`unitPriceMinor` via exact integer KSh parsing), confirmed Activate/Deactivate & Customer Visibility controls, Allocate/Deallocate/Adjust/Reverse stock modals, paginated Movement History tab, and `ADMIN`-only read-only Reconciliation modal (`WORKER` read-only).
- **Gate:** `client/src/pages/ProductsPage.test.tsx` (7/7), `npm test` (206/206), `npm run typecheck`, `npm run build`.

## Stage 4B.3B — Customer Catalogue Frontend (Complete)
- **Customer (`/home/products`, `/home/products/:id`):** Replaced placeholder with live `/api/catalogue` browsing (`CustomerCataloguePage`, `CustomerProductDetailPage`, `CatalogueImage`), category/availability/search/sort controls, `formatKsh` pricing, `StatusDot` availability badges, and loading/error+retry/empty states (no cart/orders yet).
- **Gate:** `client/src/pages/CustomerCataloguePage.test.tsx` (5/5), `npm test` (211/211), `npm run typecheck`, `npm run build`, live browser E2E (`5` viewports).

## Stage 4B.4 — Integration QA & Independent Acceptance Audit
- Playwright browser E2E across `ADMIN`, `MANAGER`, `WORKER`, and `CUSTOMER` at `1440`, `1024`, `768`, `390`, `360` px on an isolated test DB.
- Verify `server/prisma/dev.db` preservation and produce `docs/PHASE_4B_COMPLETION_REPORT.md` + `DEVELOPMENT_STATUS.md` update.
