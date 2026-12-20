import { Prisma } from '@prisma/client';

type TxClient = Prisma.TransactionClient;

export type LockableTable =
  | 'Product'
  | 'EggCollection'
  | 'Order'
  | 'Delivery'
  | 'FeedType'
  | 'Medication'
  | 'MedicationBatch'
  | 'Supplier'
  | 'TreatmentAdministration';

function normalizeIds(ids: readonly (number | null | undefined)[]): number[] {
  const unique = new Set<number>();
  for (const id of ids) {
    if (typeof id === 'number' && Number.isInteger(id) && id > 0) {
      unique.add(id);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Acquires PostgreSQL row-level exclusive locks (`SELECT ... FOR UPDATE`) on the given rows
 * in deterministic `id ASC` order to prevent deadlocks and lost updates under `READ COMMITTED`.
 * Uses static SQL tagged templates only (zero dynamic identifier interpolation).
 */
export async function lockRowsById(
  tx: TxClient,
  table: LockableTable,
  ids: readonly (number | null | undefined)[],
): Promise<void> {
  const sorted = normalizeIds(ids);
  if (sorted.length === 0) return;

  const idList = Prisma.join(sorted);
  switch (table) {
    case 'Product':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Product" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'EggCollection':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "EggCollection" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'Order':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Order" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'Delivery':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Delivery" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'FeedType':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "FeedType" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'Medication':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Medication" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'MedicationBatch':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "MedicationBatch" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'Supplier':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Supplier" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
    case 'TreatmentAdministration':
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "TreatmentAdministration" WHERE "id" IN (${idList}) ORDER BY "id" ASC FOR UPDATE`);
      return;
  }
}

export async function lockRowById(
  tx: TxClient,
  table: LockableTable,
  id: number | null | undefined,
): Promise<void> {
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return;
  await lockRowsById(tx, table, [id]);
}
