import {
  computeProductAvailabilityStatus,
  type CartItemDetail,
  type CartSummary,
  type CartUpsertItemInput,
} from '@ziwani/shared';
import type { Prisma } from '@prisma/client';
import { badRequest, conflict, notFound } from '../lib/httpError';
import { prisma } from '../lib/prisma';

const CART_INCLUDE = {
  items: {
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
          saleUnitLabel: true,
          unitPriceMinor: true,
          availableUnits: true,
          reservedUnits: true,
          lowStockThresholdUnits: true,
          isActive: true,
          isCustomerVisible: true,
        },
      },
    },
    orderBy: [{ id: 'asc' }],
  },
} satisfies Prisma.CartInclude;

type CartWithItems = Prisma.CartGetPayload<{ include: typeof CART_INCLUDE }>;

async function getOverdueReservedUnitsMap(
  db: Prisma.TransactionClient | typeof prisma,
  productIds: number[],
): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (productIds.length === 0) return map;
  const rows = await db.stockReservation.groupBy({
    by: ['productId'],
    where: {
      productId: { in: productIds },
      status: 'ACTIVE',
      order: {
        status: 'PENDING_PAYMENT',
        reservationExpiresAt: { not: null, lte: new Date() },
      },
    },
    _sum: { quantityUnits: true },
  });
  for (const row of rows) {
    map.set(row.productId, row._sum.quantityUnits ?? 0);
  }
  return map;
}

function toCartSummary(cart: CartWithItems, overdueMap: Map<number, number>): CartSummary {
  let subtotalMinor = 0;
  let itemCount = 0;

  const items: CartItemDetail[] = cart.items.map((item) => {
    const p = item.product;
    const overdueUnits = overdueMap.get(p.id) ?? 0;
    const unreserved = Math.max(0, p.availableUnits - p.reservedUnits + overdueUnits);
    const availabilityStatus = computeProductAvailabilityStatus(unreserved, p.lowStockThresholdUnits);
    const isAvailableForOrder = p.isActive && p.isCustomerVisible && unreserved >= item.quantityUnits;
    const lineTotalMinor = p.unitPriceMinor * item.quantityUnits;
    subtotalMinor += lineTotalMinor;
    itemCount += item.quantityUnits;

    return {
      id: item.id,
      productId: p.id,
      sku: p.sku,
      name: p.name,
      saleUnitLabel: p.saleUnitLabel,
      unitPriceMinor: p.unitPriceMinor,
      quantityUnits: item.quantityUnits,
      lineTotalMinor,
      availabilityStatus,
      isAvailableForOrder,
    };
  });

  return {
    id: cart.id,
    items,
    itemCount,
    subtotalMinor,
    updatedAt: cart.updatedAt.toISOString(),
  };
}

export async function getCustomerCart(userId: number): Promise<CartSummary> {
  const cart = await prisma.cart.upsert({
    where: { userId },
    create: { userId },
    update: {},
    include: CART_INCLUDE,
  });
  const overdueMap = await getOverdueReservedUnitsMap(
    prisma,
    cart.items.map((it) => it.productId),
  );
  return toCartSummary(cart, overdueMap);
}

export async function upsertCustomerCartItem(
  userId: number,
  input: CartUpsertItemInput,
): Promise<CartSummary> {
  const updated = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      select: {
        id: true,
        name: true,
        isActive: true,
        isCustomerVisible: true,
        availableUnits: true,
        reservedUnits: true,
      },
    });
    if (!product || !product.isActive || !product.isCustomerVisible) {
      throw notFound('Product is not available in the customer catalogue.');
    }

    const overdueMap = await getOverdueReservedUnitsMap(tx, [product.id]);
    const overdueUnits = overdueMap.get(product.id) ?? 0;
    const unreserved = Math.max(0, product.availableUnits - product.reservedUnits + overdueUnits);
    if (input.quantityUnits > unreserved) {
      throw conflict(`${product.name} does not have enough available stock for the requested quantity.`);
    }

    const cart = await tx.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });

    await tx.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId: product.id } },
      create: { cartId: cart.id, productId: product.id, quantityUnits: input.quantityUnits },
      update: { quantityUnits: input.quantityUnits },
    });

    const refreshed = await tx.cart.findUniqueOrThrow({
      where: { id: cart.id },
      include: CART_INCLUDE,
    });
    const summaryOverdueMap = await getOverdueReservedUnitsMap(
      tx,
      refreshed.items.map((it) => it.productId),
    );
    return toCartSummary(refreshed, summaryOverdueMap);
  });

  return updated;
}

export async function removeCustomerCartItem(userId: number, productId: number): Promise<CartSummary> {
  if (!Number.isInteger(productId) || productId <= 0) {
    throw badRequest('Invalid product ID.');
  }

  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });

    const del = await tx.cartItem.deleteMany({
      where: { cartId: cart.id, productId },
    });
    if (del.count === 0) {
      throw notFound('Cart item not found.');
    }

    const refreshed = await tx.cart.findUniqueOrThrow({
      where: { id: cart.id },
      include: CART_INCLUDE,
    });
    const overdueMap = await getOverdueReservedUnitsMap(
      tx,
      refreshed.items.map((it) => it.productId),
    );
    return toCartSummary(refreshed, overdueMap);
  });
}

export async function clearCustomerCart(userId: number): Promise<CartSummary> {
  return prisma.$transaction(async (tx) => {
    const cart = await tx.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    const refreshed = await tx.cart.findUniqueOrThrow({
      where: { id: cart.id },
      include: CART_INCLUDE,
    });
    return toCartSummary(refreshed, new Map());
  });
}
