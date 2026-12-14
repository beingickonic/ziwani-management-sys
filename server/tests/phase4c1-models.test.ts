import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeUser, resetDb } from './helpers';

async function cleanPhase4cTables() {
  await prisma.delivery.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.paymentTransaction.deleteMany();
  await prisma.orderStatusHistory.deleteMany();
  await prisma.stockReservation.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.deliveryZone.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.cart.deleteMany();
}

beforeEach(async () => {
  await cleanPhase4cTables();
  await resetDb();
});

describe('Phase 4C.1 Schema Models & Constraints', () => {
  it('supports Cart, DeliveryZone, Order, OrderItem, StockReservation, PaymentTransaction, Refund, Delivery, and preserves Product.reservedUnits', async () => {
    const admin = await makeUser({ role: 'ADMIN' });
    const customer = await makeUser({ role: 'CUSTOMER' });
    const driver = await makeUser({ role: 'DRIVER' });

    const product = await prisma.product.create({
      data: {
        sku: 'EGG-4C1',
        name: '30-Egg Tray',
        category: 'EGGS',
        saleUnitLabel: 'Tray',
        baseUnitType: 'EGG_PIECES',
        baseUnitsPerSaleUnit: 30,
        unitPriceMinor: 45000,
        availableUnits: 20,
        createdById: admin.user.id,
      },
    });
    expect(product.reservedUnits).toBe(0);

    const cart = await prisma.cart.create({ data: { userId: customer.user.id } });
    await prisma.cartItem.create({ data: { cartId: cart.id, productId: product.id, quantityUnits: 2 } });

    const zone = await prisma.deliveryZone.create({
      data: { name: 'Meru CBD', feeMinor: 20000, isActive: true },
    });

    const order = await prisma.order.create({
      data: {
        orderNumber: 'ZWN-20261214-0001',
        customerId: customer.user.id,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'UNPAID',
        fulfilmentMethod: 'FARM_DELIVERY',
        paymentMethod: 'MPESA_STK',
        deliveryZoneId: zone.id,
        deliveryAddress: 'Makutano, Meru',
        deliveryPhone: '+254700000001',
        subtotalMinor: 90000,
        deliveryFeeMinor: 20000,
        totalMinor: 110000,
        idempotencyKey: '4c1-order-1',
        reservationExpiresAt: new Date('2026-12-14T12:45:00.000Z'),
      },
    });

    await prisma.orderItem.create({
      data: {
        orderId: order.id,
        productId: product.id,
        skuSnapshot: product.sku,
        nameSnapshot: product.name,
        saleUnitLabelSnapshot: product.saleUnitLabel,
        unitPriceMinorSnapshot: product.unitPriceMinor,
        quantityUnits: 2,
        lineTotalMinor: 90000,
      },
    });

    await prisma.stockReservation.create({
      data: {
        orderId: order.id,
        productId: product.id,
        quantityUnits: 2,
        status: 'ACTIVE',
        expiresAt: order.reservationExpiresAt,
      },
    });

    await prisma.orderStatusHistory.create({
      data: { orderId: order.id, fromStatus: null, toStatus: 'PENDING_PAYMENT', actorId: customer.user.id },
    });

    const payment = await prisma.paymentTransaction.create({
      data: {
        orderId: order.id,
        method: 'MPESA_STK',
        status: 'VERIFIED',
        amountMinor: 110000,
        externalRef: 'MPE4C1XYZ',
        checkoutRequestId: 'ws_CO_4C1_1',
        idempotencyKey: '4c1-pay-1',
        verifiedById: admin.user.id,
        verifiedAt: new Date('2026-12-14T12:05:00.000Z'),
      },
    });

    const refund = await prisma.refund.create({
      data: {
        orderId: order.id,
        paymentTransactionId: payment.id,
        amountMinor: 20000,
        status: 'PROCESSED',
        reason: 'Partial adjustment',
        idempotencyKey: '4c1-ref-1',
        requestedById: admin.user.id,
        approvedById: admin.user.id,
        processedAt: new Date('2026-12-14T12:10:00.000Z'),
      },
    });
    expect(refund.amountMinor).toBe(20000);

    const delivery = await prisma.delivery.create({
      data: {
        orderId: order.id,
        driverId: driver.user.id,
        assignedById: admin.user.id,
        status: 'ASSIGNED',
      },
    });
    expect(delivery.status).toBe('ASSIGNED');

    // Unique constraints enforced
    await expect(
      prisma.paymentTransaction.create({
        data: {
          orderId: order.id,
          method: 'MPESA_STK',
          status: 'VERIFIED',
          amountMinor: 110000,
          externalRef: 'MPE4C1XYZ',
          idempotencyKey: '4c1-pay-dup-ref',
        },
      }),
    ).rejects.toThrow();

    // Restrictive FK prevents deleting product referenced by order/reservation
    await expect(prisma.product.delete({ where: { id: product.id } })).rejects.toThrow();

    // Clean up order tables before afterEach/resetDb
    await cleanPhase4cTables();
  });
});
