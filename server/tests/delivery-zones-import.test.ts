import { beforeEach, describe, expect, it } from 'vitest';
import { importDeliveryZones, INITIAL_DELIVERY_ZONES } from '../scripts/import-delivery-zones';
import { prisma } from '../src/lib/prisma';
import { resetDb } from './helpers';

describe('Delivery Zones Import Script', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('imports the 7 delivery zones idempotently without modifying edited existing zones, matches names case-insensitively, writes audit logs, and blocks production without --force', async () => {
    await expect(importDeliveryZones({ nodeEnv: 'production', force: false })).rejects.toThrow(/--force/i);

    // Pre-create one zone with different case and edited fee/description
    await prisma.deliveryZone.create({
      data: {
        name: 'meru town and environs',
        description: 'Custom edited description',
        feeMinor: 18000,
        isActive: true,
      },
    });

    const first = await importDeliveryZones({ nodeEnv: 'development', force: false });
    expect(first).toEqual({ created: 6, skipped: 1 });

    const allZones = await prisma.deliveryZone.findMany();
    expect(allZones).toHaveLength(INITIAL_DELIVERY_ZONES.length);

    // Edited zone was NOT overwritten
    const meru = allZones.find((z) => z.name === 'meru town and environs');
    expect(meru?.description).toBe('Custom edited description');
    expect(meru?.feeMinor).toBe(18000);

    // Audit logs written only for the 6 created zones
    const audits = await prisma.auditLog.findMany({ where: { action: 'DELIVERY_ZONE_IMPORTED' } });
    expect(audits).toHaveLength(6);

    // Second run changes nothing
    const second = await importDeliveryZones({ nodeEnv: 'production', force: true });
    expect(second).toEqual({ created: 0, skipped: 7 });
    expect(await prisma.auditLog.count({ where: { action: 'DELIVERY_ZONE_IMPORTED' } })).toBe(6);
  });
});
