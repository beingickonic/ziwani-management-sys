import type { DeliveryMode } from '@ziwani/shared';
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prisma } from '../src/lib/prisma';

loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

export interface ZoneSeedSpec {
  name: string;
  deliveryMode: DeliveryMode;
  description: string;
  /** Non-negative minor units, or null when awaiting administrator fee configuration. */
  feeMinor: number | null;
}

export const INITIAL_DELIVERY_ZONES: readonly ZoneSeedSpec[] = [
  {
    name: 'Meru Town and environs',
    deliveryMode: 'BODA',
    description: 'Boda delivery to your door.',
    feeMinor: null,
  },
  {
    name: 'Gitoro',
    deliveryMode: 'BODA',
    description: 'Boda delivery to your door.',
    feeMinor: null,
  },
  {
    name: 'Kithoka',
    deliveryMode: 'BODA',
    description: 'Boda delivery to your door.',
    feeMinor: null,
  },
  {
    name: 'Ruiri',
    deliveryMode: 'BODA',
    description: 'Boda delivery to your door.',
    feeMinor: null,
  },
  {
    name: 'Nkubu',
    deliveryMode: 'PARCEL',
    description: 'Meru to Nkubu parcel. Collect at stage.',
    feeMinor: null,
  },
  {
    name: 'Isiolo',
    deliveryMode: 'PARCEL',
    description: 'Meru to Isiolo parcel. Collect at stage.',
    feeMinor: null,
  },
  {
    name: 'Timau / Nanyuki',
    deliveryMode: 'PARCEL',
    description: 'Meru to Timau / Nanyuki parcel. Collect at stage.',
    feeMinor: null,
  },
  {
    name: 'Maua',
    deliveryMode: 'PARCEL',
    description: 'Meru to Maua parcel. Collect at stage.',
    feeMinor: null,
  },
  {
    name: 'Chuka',
    deliveryMode: 'PARCEL',
    description: 'Meru to Chuka parcel. Collect at Chuka stage.',
    feeMinor: 15000,
  },
];

export interface ImportDeliveryZonesResult {
  created: number;
  skipped: number;
  createdNames: string[];
  skippedNames: string[];
  requiresFeeConfiguration: string[];
}

export async function importDeliveryZones(options?: {
  force?: boolean;
  nodeEnv?: string;
}): Promise<ImportDeliveryZonesResult> {
  const env = options?.nodeEnv ?? process.env.NODE_ENV;
  const force = options?.force ?? process.argv.includes('--force');

  if (env === 'production' && !force) {
    throw new Error('Refusing to run import-delivery-zones in production without --force.');
  }

  const existing = await prisma.deliveryZone.findMany({
    select: { id: true, name: true, feeMinor: true },
  });
  const existingMap = new Map(existing.map((z) => [z.name.trim().toLowerCase(), z]));

  let created = 0;
  let skipped = 0;
  const createdNames: string[] = [];
  const skippedNames: string[] = [];
  const requiresFeeConfiguration: string[] = [];

  for (const spec of INITIAL_DELIVERY_ZONES) {
    const key = spec.name.trim().toLowerCase();
    const existingZone = existingMap.get(key);
    if (existingZone) {
      skipped += 1;
      skippedNames.push(spec.name);
      if (existingZone.feeMinor === null || existingZone.feeMinor < 0) {
        requiresFeeConfiguration.push(existingZone.name);
      }
      continue;
    }

    const row = await prisma.deliveryZone.create({
      data: {
        name: spec.name,
        deliveryMode: spec.deliveryMode,
        description: spec.description,
        feeMinor: spec.feeMinor,
        isActive: true,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: null,
        action: 'DELIVERY_ZONE_IMPORTED',
        entity: 'DeliveryZone',
        entityId: String(row.id),
        detail: `name=${row.name}, deliveryMode=${row.deliveryMode}, feeMinor=${row.feeMinor}`,
      },
    });

    existingMap.set(key, { id: row.id, name: row.name, feeMinor: row.feeMinor });
    created += 1;
    createdNames.push(row.name);
    if (row.feeMinor === null || row.feeMinor < 0) {
      requiresFeeConfiguration.push(row.name);
    }
  }

  return { created, skipped, createdNames, skippedNames, requiresFeeConfiguration };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  importDeliveryZones()
    .then((res) => {
      console.log(
        `Delivery zones import complete: created=${res.created}, skipped=${res.skipped}, requiresFeeConfiguration=${res.requiresFeeConfiguration.length}`,
      );
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
