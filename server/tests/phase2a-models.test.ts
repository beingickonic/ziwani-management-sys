import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeUser, resetDb } from './helpers';

beforeEach(resetDb);

describe('Phase 2A Prisma models & data integrity', () => {
  it('enforces unique house codes and unique flock references', async () => {
    const { user } = await makeUser({ role: 'ADMIN' });
    const h1 = await prisma.house.create({
      data: { code: 'H-01', name: 'House 1', houseType: 'LAYER', capacity: 1000, createdById: user.id },
    });

    await expect(
      prisma.house.create({
        data: { code: 'H-01', name: 'Duplicate', houseType: 'LAYER', capacity: 500 },
      }),
    ).rejects.toThrow();

    await prisma.flock.create({
      data: {
        reference: 'FLK-001',
        name: 'Flock 1',
        poultryType: 'LAYER',
        initialPopulation: 800,
        currentPopulation: 800,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: h1.id,
        createdById: user.id,
      },
    });

    await expect(
      prisma.flock.create({
        data: {
          reference: 'FLK-001',
          name: 'Duplicate Flock',
          poultryType: 'LAYER',
          initialPopulation: 100,
          currentPopulation: 100,
          arrivalDate: new Date('2026-12-01T00:00:00Z'),
          houseId: h1.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects invalid foreign keys and protects historical houses and flocks from deletion', async () => {
    const { user } = await makeUser({ role: 'ADMIN' });
    await expect(
      prisma.flock.create({
        data: {
          reference: 'FLK-BAD',
          name: 'No House',
          poultryType: 'BROILER',
          initialPopulation: 100,
          currentPopulation: 100,
          arrivalDate: new Date('2026-12-01T00:00:00Z'),
          houseId: 999999,
        },
      }),
    ).rejects.toThrow();

    const house = await prisma.house.create({
      data: { code: 'H-02', name: 'House 2', houseType: 'BROILER', capacity: 500, createdById: user.id },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-002',
        name: 'Broilers',
        poultryType: 'BROILER',
        initialPopulation: 400,
        currentPopulation: 400,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: house.id,
        createdById: user.id,
      },
    });
    await prisma.flockEvent.create({
      data: {
        flockId: flock.id,
        eventType: 'PLACEMENT',
        quantityDelta: 400,
        populationBefore: 0,
        populationAfter: 400,
        toHouseId: house.id,
        eventDate: new Date('2026-12-01T00:00:00Z'),
        recordedById: user.id,
      },
    });

    // Foreign key RESTRICT prevents deleting a house with flocks or a flock with events
    await expect(prisma.house.delete({ where: { id: house.id } })).rejects.toThrow();
    await expect(prisma.flock.delete({ where: { id: flock.id } })).rejects.toThrow();
  });

  it('rolls back multi-record flock + event operations atomically on failure', async () => {
    const { user } = await makeUser({ role: 'ADMIN' });
    const house = await prisma.house.create({
      data: { code: 'H-03', name: 'House 3', houseType: 'LAYER', capacity: 500, createdById: user.id },
    });
    const flock = await prisma.flock.create({
      data: {
        reference: 'FLK-003',
        name: 'Layers 3',
        poultryType: 'LAYER',
        initialPopulation: 300,
        currentPopulation: 300,
        arrivalDate: new Date('2026-12-01T00:00:00Z'),
        houseId: house.id,
        createdById: user.id,
      },
    });

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.flock.update({
          where: { id: flock.id },
          data: { currentPopulation: 295 },
        });
        await tx.flockEvent.create({
          data: {
            flockId: flock.id,
            eventType: 'MORTALITY',
            quantityDelta: -5,
            populationBefore: 300,
            populationAfter: 295,
            eventDate: new Date('2026-12-02T00:00:00Z'),
            recordedById: user.id,
          },
        });
        throw new Error('Simulated failure after partial writes');
      }),
    ).rejects.toThrow('Simulated failure');

    const reloaded = await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } });
    expect(reloaded.currentPopulation).toBe(300);
    expect(await prisma.flockEvent.count({ where: { flockId: flock.id } })).toBe(0);
  });

  it('preserves full population ledger consistency across placement, addition, mortality and transfer', async () => {
    const { user } = await makeUser({ role: 'MANAGER' });
    const h1 = await prisma.house.create({
      data: { code: 'H-A', name: 'House A', houseType: 'LAYER', capacity: 1000, createdById: user.id },
    });
    const h2 = await prisma.house.create({
      data: { code: 'H-B', name: 'House B', houseType: 'LAYER', capacity: 1000, createdById: user.id },
    });

    const flock = await prisma.$transaction(async (tx) => {
      const f = await tx.flock.create({
        data: {
          reference: 'FLK-004',
          name: 'Ledger Test',
          poultryType: 'LAYER',
          initialPopulation: 500,
          currentPopulation: 500,
          arrivalDate: new Date('2026-12-01T00:00:00Z'),
          houseId: h1.id,
          createdById: user.id,
        },
      });
      await tx.flockEvent.create({
        data: {
          flockId: f.id,
          eventType: 'PLACEMENT',
          quantityDelta: 500,
          populationBefore: 0,
          populationAfter: 500,
          toHouseId: h1.id,
          eventDate: new Date('2026-12-01T00:00:00Z'),
          recordedById: user.id,
        },
      });
      await tx.flock.update({ where: { id: f.id }, data: { currentPopulation: 550 } });
      await tx.flockEvent.create({
        data: {
          flockId: f.id,
          eventType: 'ADDITION',
          quantityDelta: 50,
          populationBefore: 500,
          populationAfter: 550,
          eventDate: new Date('2026-12-02T00:00:00Z'),
          recordedById: user.id,
        },
      });
      await tx.flock.update({ where: { id: f.id }, data: { currentPopulation: 547 } });
      await tx.flockEvent.create({
        data: {
          flockId: f.id,
          eventType: 'MORTALITY',
          quantityDelta: -3,
          populationBefore: 550,
          populationAfter: 547,
          eventDate: new Date('2026-12-03T00:00:00Z'),
          reason: 'Natural',
          recordedById: user.id,
        },
      });
      await tx.flock.update({ where: { id: f.id }, data: { houseId: h2.id } });
      await tx.flockEvent.create({
        data: {
          flockId: f.id,
          eventType: 'HOUSE_TRANSFER',
          quantityDelta: 0,
          populationBefore: 547,
          populationAfter: 547,
          fromHouseId: h1.id,
          toHouseId: h2.id,
          eventDate: new Date('2026-12-04T00:00:00Z'),
          recordedById: user.id,
        },
      });
      return f;
    });

    const events = await prisma.flockEvent.findMany({ where: { flockId: flock.id }, orderBy: { id: 'asc' } });
    expect(events).toHaveLength(4);
    const sumDelta = events.reduce((acc, e) => acc + e.quantityDelta, 0);
    const reloaded = await prisma.flock.findUniqueOrThrow({ where: { id: flock.id } });
    expect(sumDelta).toBe(reloaded.currentPopulation);
    expect(reloaded.houseId).toBe(h2.id);
  });
});
