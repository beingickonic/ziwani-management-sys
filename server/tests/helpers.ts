import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { Role, UserStatus } from '@ziwani/shared';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';

if (
  process.env.ZIWANI_TEST_PG_VERIFIED !== 'true' ||
  !process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL ||
  (!process.env.DATABASE_URL.startsWith('postgres://') &&
    !process.env.DATABASE_URL.startsWith('postgresql://'))
) {
  throw new Error('Refusing to run tests outside the verified Neon PostgreSQL test branch.');
}

export const app = createApp();
export const PASSWORD = 'Correct-horse-9';

const APP_TABLES = [
  'AuditLog',
  'Cart',
  'CartItem',
  'Delivery',
  'DeliveryZone',
  'EggCollection',
  'EggCollectionAllocation',
  'EggPackagingUnit',
  'FeedStockMovement',
  'FeedType',
  'FinanceCategory',
  'FinanceEntry',
  'Flock',
  'FlockEvent',
  'HealthIncident',
  'HealthObservation',
  'House',
  'LoginAttempt',
  'Medication',
  'MedicationBatch',
  'MedicationStockMovement',
  'Notification',
  'Order',
  'OrderItem',
  'OrderStatusHistory',
  'PaymentTransaction',
  'Product',
  'ProductAllocationMovement',
  'Refund',
  'StockReservation',
  'Supplier',
  'SupplierDelivery',
  'SupplierPayment',
  'Treatment',
  'TreatmentAdministration',
  'User',
  'VaccinationRecord',
  'VaccinationSchedule',
  'Vaccine',
  'VeterinaryConsultation',
  'WithdrawalRestriction',
] as const;

/**
 * Truncates only tables that currently contain rows in a single PostgreSQL round-trip,
 * avoiding unnecessary relfilenode churn across empty tables on Neon Lakebase storage.
 */
const RESET_NON_EMPTY_SQL = `
DO $$
DECLARE
  tbl text;
  has_rows boolean;
  to_truncate text[] := ARRAY[]::text[];
  all_tables text[] := ARRAY[${APP_TABLES.map((t) => `'${t}'`).join(', ')}];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I LIMIT 1)', 'public', tbl) INTO has_rows;
    IF has_rows THEN
      to_truncate := array_append(to_truncate, format('%I.%I', 'public', tbl));
    END IF;
  END LOOP;
  IF array_length(to_truncate, 1) > 0 THEN
    EXECUTE 'TRUNCATE TABLE ' || array_to_string(to_truncate, ', ') || ' RESTART IDENTITY CASCADE';
  END IF;
END $$;
`;

export async function resetDb() {
  await prisma.$executeRawUnsafe(RESET_NON_EMPTY_SQL);
}

let counter = 0;
export async function makeUser(opts: { role?: Role; status?: UserStatus; email?: string; password?: string } = {}) {
  counter += 1;
  const email = opts.email ?? `user${counter}-${Date.now()}@example.com`;
  const user = await prisma.user.create({
    data: {
      email,
      fullName: `Test user ${counter}`,
      passwordHash: await bcrypt.hash(opts.password ?? PASSWORD, 4),
      role: opts.role ?? 'WORKER',
      status: opts.status ?? 'ACTIVE',
    },
  });
  return { user, email };
}

export interface Session {
  cookie: string;
  csrf: string;
}

export async function signIn(email: string, password = PASSWORD): Promise<Session> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Sign-in failed with ${res.status}: ${JSON.stringify(res.body)}`);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  const cookie = setCookie.map((c) => c.split(';')[0]).join('; ');
  return { cookie, csrf: (res.body as { csrfToken: string }).csrfToken };
}
