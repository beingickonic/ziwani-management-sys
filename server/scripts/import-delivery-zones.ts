import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { prisma } from '../src/lib/prisma';

loadDotenv({ path: resolve(import.meta.dirname, '../.env'), quiet: true });

export interface ZoneSeedSpec {
  name: string;
  description: string;
  feeMinor: number;
}

export const INITIAL_DELIVERY_ZONES: readonly ZoneSeedSpec[] = [
  {
    name: 'Meru Town and environs',
    description: 'Boda delivery to your door. Areas: CBD, Makutano, Kaaga, Gakoromone, Milimani, KEMU.',
    feeMinor: 15000,
  },
  {
    name: 'Gitoro, Kithoka and Ruiri',
    description: 'Boda delivery to your door. Areas: Kithoka, Gitoro, Ruiri, Nchiru.',
    feeMinor: 25000,
  },
  {
    name: 'Nkubu and Imenti South',
    description: 'Sent as a matatu parcel. You collect at the stage. Areas: Gitimbine, Kariene, Kanyakine, Nkubu town.',
    feeMinor: 30000,
  },
  {
    name: 'Isiolo town',
    description: 'Sent as a shuttle parcel. You collect at the stage. Areas: Gambela, Isiolo CBD stage.',
    feeMinor: 35000,
  },
  {
    name: 'Timau and Nanyuki',
    description: 'Sent as a shuttle parcel. You collect at the stage. Areas: Kiirua, Subuiga, Timau, Nanyuki stage.',
    feeMinor: 40000,
  },
  {
    name: 'Maua and Igembe',
    description: 'Sent as a matatu parcel. You collect at the stage. Areas: Kianjai, Muthara, Kangeta, Maua stage.',
    feeMinor: 45000,
  },
  {
    name: 'Chuka and Chogoria',
    description: 'Sent as a shuttle parcel. You collect at the stage. Areas: Chogoria, Marima, Chuka stage.',
    feeMinor: 50000,
  },
];

export async function importDeliveryZones(options?: {
  force?: boolean;
  nodeEnv?: string;
}): Promise<{ created: number; skipped: number }> {
  const env = options?.nodeEnv ?? process.env.NODE_ENV;
  const force = options?.force ?? process.argv.includes('--force');

  if (env === 'production' && !force) {
    throw new Error('Refusing to run import-delivery-zones in production without --force.');
  }

  const existing = await prisma.deliveryZone.findMany({ select: { id: true, name: true } });
  const existingNames = new Set(existing.map((z) => z.name.trim().toLowerCase()));

  let created = 0;
  let skipped = 0;

  for (const spec of INITIAL_DELIVERY_ZONES) {
    if (existingNames.has(spec.name.trim().toLowerCase())) {
      skipped += 1;
      continue;
    }

    const row = await prisma.deliveryZone.create({
      data: {
        name: spec.name,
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
        detail: `name=${row.name}, feeMinor=${row.feeMinor}`,
      },
    });

    existingNames.add(spec.name.trim().toLowerCase());
    created += 1;
  }

  return { created, skipped };
}

const isCliEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCliEntry) {
  importDeliveryZones()
    .then((res) => {
      console.log(`Delivery zones import complete: created=${res.created}, skipped=${res.skipped}`);
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
