# Phase 4B.3B Implementation Report — Customer-Facing Product Catalogue UI

**Date:** 2026-12-14  
**Stage:** Phase 4B.3B — Customer-Facing Product Catalogue UI (`client/` only)  
**Verdict:** **READY FOR INDEPENDENT ACCEPTANCE**  
**Baseline:** Branch `main`, tag `v1.0.0-dev` preserved; no Git commits or tags created; no backend, Prisma schema, or `dev.db` modifications.

---

## 1. Scope Completed & Files Changed

- **Created `client/src/services/catalogue.ts`**: Customer-only API client consuming `GET /api/catalogue` (`search`, `category`) and `GET /api/catalogue/:id`. Never calls or exposes `/api/products*` internal stock endpoints.
- **Created `client/src/features/catalogue/CatalogueImage.tsx`**: Renders optional curated `https://` product images with consistent `aspect-[4/3]` + `object-cover`, neutral placeholder when `imageUrl` is null, and graceful `onError` fallback to placeholder.
- **Created `client/src/pages/CustomerCataloguePage.tsx`**: Live customer catalogue at `/home/products` with search (name/SKU), category filter (`PRODUCT_CATEGORIES`), availability filter (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`), sorting (`NAME_ASC`, `PRICE_ASC`, `PRICE_DESC`), clear filters, result count, `formatKsh(unitPriceMinor)` pricing, `StatusDot` availability badges, and loading/empty/error+retry states.
- **Created `client/src/pages/CustomerProductDetailPage.tsx`**: Customer-safe product detail view at `/home/products/:id` with `Back to catalogue` navigation, `404` / error+retry handling, and honest notice that online ordering/checkout is not enabled yet.
- **Modified `client/src/pages/HomePage.tsx`**: Updated the `Products` shortcut description and re-exported `CustomerCataloguePage` as `CustomerProductsPage`.
- **Modified `client/src/app/App.tsx`**: Mounted `/home/products` (`CustomerCataloguePage`) and `/home/products/:id` (`CustomerProductDetailPage`) inside `<RequireRole roles={['CUSTOMER']} />`.
- **Modified `client/src/pages/HomePage.test.tsx`**: Updated placeholder assertion to reflect that `Products` is now live while `Orders` and `Deliveries` remain awaiting-module placeholders.
- **Created `client/src/pages/CustomerCataloguePage.test.tsx`**: 5 integration tests covering all required UI states, filters, sorting, broken images, customer-safe fields, and role protection.

---

## 2. Customer Catalogue API Contract & Privacy

- **Endpoints Used:** `GET /api/catalogue` (`{ items: CustomerCatalogueItem[] }`) and `GET /api/catalogue/:id` (`{ item: CustomerCatalogueItem }`).
- **Fields Exposed:** Only `id`, `sku`, `name`, `category`, `description`, `imageUrl`, `saleUnitLabel`, `unitPriceMinor`, and qualitative `availabilityStatus` (`In Stock`, `Low Stock`, `Out of Stock`).
- **Excluded:** `availableUnits`, `lowStockThresholdUnits`, `ProductAllocationMovement`, `EggCollectionAllocation`, `sourceFlockId`, supplier/vet records, and any cart/checkout/order/payment controls.

---

## 3. Verification Results

| Check | Command | Exit Code / Result |
|---|---|---|
| Prisma validation & status | `cd server; npx prisma validate; npx prisma migrate status` | Exit `0` — schema valid, 10 migrations up to date |
| TypeScript typecheck | `npm run typecheck` (`shared`, `server`, `client`) | Exit `0` — 0 errors |
| Production build | `npm run build` (`client`) | Exit `0` |
| Full automated test suite | `npm test` | Exit `0` — **211/211 passed**, `0` failed, `0` skipped across `40` files (`shared`: 20/20, `server`: 123/123, `client`: 68/68 incl. `CustomerCataloguePage.test.tsx` 5/5 & `HomePage.test.tsx` 4/4) |
| Live Browser E2E (`scratch/e2e-4b3b.ts`) | `npx tsx scratch/e2e-4b3b.ts` (`scratch/e2e-4b3b.db`, ports `4102`/`5201`) | Exit `0` — `CUSTOMER` browsing, search, category/availability filters, `PRICE_DESC` sort, empty search state + Clear filters, product details, exact `GET /api/catalogue` JSON key verification (`id, sku, name, category, description, imageUrl, saleUnitLabel, unitPriceMinor, availabilityStatus`), `CUSTOMER` `403` on `/api/products`, `WORKER`/`DISPATCHER`/`DRIVER` blocked from `/home/products` and `403` on `/api/catalogue`, `0` page errors |
| 5-Viewport Responsive QA | `1440px`, `1024px`, `768px`, `390px`, `360px` | `0` horizontal overflow (`scrollWidth <= innerWidth`), screenshots saved in `docs/qa/phase-4b-3b/catalogue-{1440,1024,768,390,360}.png` (`1440` and `360` visually inspected) |
| Development DB preservation | Read-only check vs `scratch/dev.db.pre-4b3b-20261214.bak` (`528,384` bytes, SHA-256 `A175B09D8D94ABB257931BB1B10FF9E3D86C2B966AE359E20E43AA58DD2DBE4F`) | `TABLES_CHECKED=27 DIFFS=2`: `AuditLog 26 -> 27` (`LOGIN_SUCCESS`) and `LoginAttempt 58 -> 59` (`success: 1`) from a local host login; **0 changes to any farm/product/application data table** |
| Git & tag preservation | `git branch --show-current; git tag -l "v1.0.0-dev"` | `main`, `v1.0.0-dev` intact; no commits or tags created |

---

## 4. Known Limitations & Deferred Work

- **Carried-Forward Phase 4B.3A Limitations:**
  1. `EggCollectionItem` does not expose `remainingUnallocatedEggs`.
  2. Internal product movement history filters apply only to the currently loaded 20 movements.
  3. Three failed `LoginAttempt` rows (`55 -> 58`) from the earlier Phase 4B.3A E2E harness investigation remain legitimate audit records in `server/prisma/dev.db` (zero changes during Phase 4B.3B: `DIFFS=0`).
- **Deferred (Out of Scope):** Shopping cart, checkout, order placement, payments, invoices, deliveries, and Phase 4B.4.
