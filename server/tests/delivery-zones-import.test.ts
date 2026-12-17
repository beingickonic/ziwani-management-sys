import { beforeEach, describe, expect, it } from 'vitest';
import { importDeliveryZones, INITIAL_DELIVERY_ZONES } from '../scripts/import-delivery-zones';
import { prisma } from '../src/lib/prisma';
import { resetDb } from './helpers';

describe('Delivery Zones Import Script (9 approved zones)', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('imports the 9 approved zones idempotently without modifying edited fees or reactivating inactive zones, and blocks production without --force', async () => {
    await expect(importDeliveryZones({ nodeEnv: 'production', force: false })).rejects.toThrow(/--force/i);

    expect(INITIAL_DELIVERY_ZONES).toHaveLength(9);

    // Pre-create one edited zone (different case, custom fee) and one deliberately deactivated zone
    await prisma.deliveryZone.create({
      data: {
        name: 'meru town and environs',
        deliveryMode: 'BODA',
        description: 'Custom edited description',
        feeMinor: 18000,
        isActive: true,
      },
    });
    await prisma.deliveryZone.create({
      data: {
        name: 'Gitoro',
        deliveryMode: 'BODA',
        description: 'Temporarily paused',
        feeMinor: 25000,
        isActive: false,
      },
    });

    const first = await importDeliveryZones({ nodeEnv: 'development', force: false });
    expect(first.created).toBe(7);
    expect(first.skipped).toBe(2);
    expect(first.requiresFeeConfiguration).toHaveLength(6);
    expect(first.requiresFeeConfiguration).not.toContain('Chuka');
    expect(first.requiresFeeConfiguration).not.toContain('meru town and environs');

    const allZones = await prisma.deliveryZone.findMany();
    expect(allZones).toHaveLength(INITIAL_DELIVERY_ZONES.length);

    // Edited zone was NOT overwritten
    const meru = allZones.find((z) => z.name === 'meru town and environs');
    expect(meru?.description).toBe('Custom edited description');
    expect(meru?.feeMinor).toBe(18000);

    // Deliberately deactivated zone was NOT reactivated
    const gitoro = allZones.find((z) => z.name === 'Gitoro');
    expect(gitoro?.isActive).toBe(false);

    // Chuka has the approved KSh 150 example fee and PARCEL mode
    const chuka = allZones.find((z) => z.name === 'Chuka');
    expect(chuka?.deliveryMode).toBe('PARCEL');
    expect(chuka?.feeMinor).toBe(15000);
    expect(chuka?.isActive).toBe(true);

    // Other unconfigured zones are active with feeMinor = null (not silently free)
    const nkubu = allZones.find((z) => z.name === 'Nkubu');
    expect(nkubu?.deliveryMode).toBe('PARCEL');
    expect(nkubu?.feeMinor).toBeNull();
    expect(nkubu?.isActive).toBe(true);

    // Audit logs written only for the 7 created zones
    const audits = await prisma.auditLog.findMany({ where: { action: 'DELIVERY_ZONE_IMPORTED' } });
    expect(audits).toHaveLength(7);

    // Second run changes nothing
    const second = await importDeliveryZones({ nodeEnv: 'production', force: true });
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(9);
    expect(await prisma.auditLog.count({ where: { action: 'DELIVERY_ZONE_IMPORTED' } })).toBe(7);
  });
});
