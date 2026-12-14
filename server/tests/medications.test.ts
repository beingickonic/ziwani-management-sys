import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { app, makeUser, resetDb, signIn } from './helpers';

async function signInAgent(email: string) {
  const s = await signIn(email);
  return {
    get: (url: string) => request(app).get(url).set('Cookie', s.cookie),
    post: (url: string) => request(app).post(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
    patch: (url: string) => request(app).patch(url).set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf),
  };
}

describe('medication inventory & stock ledger API', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('manages medication catalogue, unit safety, expiry guards, and inactive protection', async () => {
    const { email } = await makeUser({ role: 'ADMIN' });
    const agent = await signInAgent(email);

    const medRes = await agent.post('/api/poultry-health/medications').send({
      code: 'OXY-200',
      name: 'Oxytetracycline 20%',
      activeIngredient: 'Oxytetracycline',
      productType: 'ANTIBIOTIC',
      formulation: 'LIQUID',
      baseUnit: 'ML',
      lowStockThresholdUnits: 500,
      storageInstructions: 'Store below 25C',
    });
    expect(medRes.status).toBe(201);
    const medId = medRes.body.medication.id;

    // Compatible metric conversion: 1.5 L -> 1500 ML
    const recRes = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-LIQ-1',
      expiryDate: '2027-06-01',
      quantity: 1.5,
      unit: 'L',
      movementDate: '2026-12-13',
      idempotencyKey: 'med-rec-unit-1',
    });
    expect(recRes.status).toBe(201);
    expect(recRes.body.movement.quantityDeltaUnits).toBe(1500);
    expect(recRes.body.movement.displayQuantity).toBe('1.5');
    expect(recRes.body.movement.displayUnit).toBe('L');

    // Cross-dimension MG -> ML is strictly rejected
    const badUnit = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-LIQ-2',
      expiryDate: '2027-06-01',
      quantity: 100,
      unit: 'MG',
      movementDate: '2026-12-13',
      idempotencyKey: 'med-rec-bad-unit',
    });
    expect(badUnit.status).toBe(400);

    // Expired batch receipt rejected
    const expReceipt = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-EXP',
      expiryDate: '2026-12-01',
      quantity: 100,
      movementDate: '2026-12-13',
      idempotencyKey: 'med-rec-exp',
    });
    expect(expReceipt.status).toBe(400);

    // Expired batch issue rejected (receive valid batch with expiry 2026-12-10 on 2026-12-01, then try issuing on 2026-12-13)
    const oldBatch = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-EXP-ISSUE',
      expiryDate: '2026-12-10',
      quantity: 100,
      movementDate: '2026-12-01',
      idempotencyKey: 'med-rec-old-batch',
    });
    expect(oldBatch.status).toBe(201);
    const expIssue = await agent.post('/api/poultry-health/medications/issues').send({
      medicationId: medId,
      batchId: oldBatch.body.movement.batchId,
      quantity: 10,
      movementDate: '2026-12-13',
      reason: 'Attempt expired issue',
      idempotencyKey: 'med-iss-exp',
    });
    expect(expIssue.status).toBe(400);

    // Deactivate medication -> preserves history, blocks new receipt/issue
    await agent.patch(`/api/poultry-health/medications/${medId}`).send({ isActive: false });
    const inactiveRec = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-INACT',
      expiryDate: '2027-06-01',
      quantity: 100,
      movementDate: '2026-12-13',
      idempotencyKey: 'med-rec-inactive',
    });
    expect(inactiveRec.status).toBe(400);
    expect((await agent.get('/api/poultry-health/medications/movements')).body.items.length).toBeGreaterThanOrEqual(2);
  });

  it('passes Scenarios A & B (concurrent issues), Scenario C (idempotency), Scenario D (reversal), and Scenario E (reconciliation)', async () => {
    const { email: adminEmail } = await makeUser({ role: 'ADMIN' });
    const { email: mgrEmail } = await makeUser({ role: 'MANAGER' });
    const adminAgent = await signInAgent(adminEmail);
    const mgrAgent = await signInAgent(mgrEmail);

    const medRes = await adminAgent.post('/api/poultry-health/medications').send({
      code: 'AMP-CONC',
      name: 'Amprolium Powder',
      activeIngredient: 'Amprolium',
      productType: 'ANTICOCCIDIAL',
      formulation: 'POWDER',
      baseUnit: 'G',
    });
    const medId = medRes.body.medication.id;

    // Scenario C (Receipt idempotency) + setup 100 units
    const recPayload = {
      medicationId: medId,
      batchNumber: 'B-CONC-1',
      expiryDate: '2027-12-31',
      quantity: 100,
      movementDate: '2026-12-13',
      idempotencyKey: 'sc-c-receipt-1',
    };
    const r1 = await mgrAgent.post('/api/poultry-health/medications/receipts').send(recPayload);
    const r2 = await mgrAgent.post('/api/poultry-health/medications/receipts').send(recPayload);
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(r2.body.deduplicated).toBe(true);
    expect(r2.body.movement.id).toBe(r1.body.movement.id);
    const batchId = r1.body.movement.batchId;

    // Scenario A: 100 units -> 2 simultaneous 70-unit issues -> [201, 400], final = 30
    const [a1, a2] = await Promise.all([
      mgrAgent.post('/api/poultry-health/medications/issues').send({
        medicationId: medId,
        batchId,
        quantity: 70,
        movementDate: '2026-12-13',
        reason: 'Concurrent issue 1',
        idempotencyKey: 'sc-a-issue-1',
      }),
      mgrAgent.post('/api/poultry-health/medications/issues').send({
        medicationId: medId,
        batchId,
        quantity: 70,
        movementDate: '2026-12-13',
        reason: 'Concurrent issue 2',
        idempotencyKey: 'sc-a-issue-2',
      }),
    ]);
    expect([a1.status, a2.status].sort()).toEqual([201, 400]);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batchId } })).currentQuantityUnits).toBe(30);

    // Scenario B: 30 units -> 4 simultaneous 15-unit issues -> [201, 201, 400, 400], final = 0
    const bResults = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        mgrAgent.post('/api/poultry-health/medications/issues').send({
          medicationId: medId,
          batchId,
          quantity: 15,
          movementDate: '2026-12-13',
          reason: `Concurrent 15 #${i}`,
          idempotencyKey: `sc-b-issue-${i}`,
        }),
      ),
    );
    expect(bResults.map((r) => r.status).sort()).toEqual([201, 201, 400, 400]);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batchId } })).currentQuantityUnits).toBe(0);

    // Scenario D & C (Reversal + Idempotency across issue/adj/reversal)
    const med2 = await adminAgent.post('/api/poultry-health/medications').send({
      code: 'VIT-REV',
      name: 'Multivitamin',
      activeIngredient: 'Vitamins',
      productType: 'VITAMIN_SUPPLEMENT',
      formulation: 'LIQUID',
      baseUnit: 'ML',
    });
    const med2Id = med2.body.medication.id;
    const rec2 = await mgrAgent.post('/api/poultry-health/medications/receipts').send({
      medicationId: med2Id,
      batchNumber: 'B-REV-1',
      expiryDate: '2027-12-31',
      quantity: 100,
      movementDate: '2026-12-13',
      idempotencyKey: 'sc-d-rec',
    });
    const b2Id = rec2.body.movement.batchId;

    const issPayload = {
      medicationId: med2Id,
      batchId: b2Id,
      quantity: 30,
      movementDate: '2026-12-13',
      reason: 'Issue 30',
      idempotencyKey: 'sc-d-iss',
    };
    const iss1 = await mgrAgent.post('/api/poultry-health/medications/issues').send(issPayload);
    const iss2 = await mgrAgent.post('/api/poultry-health/medications/issues').send(issPayload);
    expect(iss1.status).toBe(201);
    expect(iss2.status).toBe(200);
    expect(iss2.body.deduplicated).toBe(true);

    const revPayload = { reason: 'Entered wrong batch', idempotencyKey: 'sc-d-rev-1' };
    const rev1 = await mgrAgent.post(`/api/poultry-health/medications/movements/${iss1.body.movement.id}/reverse`).send(revPayload);
    const rev2 = await mgrAgent.post(`/api/poultry-health/medications/movements/${iss1.body.movement.id}/reverse`).send(revPayload);
    expect(rev1.status).toBe(201);
    expect(rev2.status).toBe(200);
    expect(rev2.body.deduplicated).toBe(true);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: b2Id } })).currentQuantityUnits).toBe(100);

    // Second reversal with a NEW key must be rejected with 409
    const revDup = await mgrAgent
      .post(`/api/poultry-health/medications/movements/${iss1.body.movement.id}/reverse`)
      .send({ reason: 'Second attempt', idempotencyKey: 'sc-d-rev-2' });
    expect(revDup.status).toBe(409);

    // Adjustments (positive & negative + idempotency)
    const posAdj = {
      medicationId: med2Id,
      batchId: b2Id,
      direction: 'POSITIVE',
      quantity: 10,
      movementDate: '2026-12-13',
      reason: 'Stock count +10',
      idempotencyKey: 'sc-c-adj-pos',
    };
    expect((await mgrAgent.post('/api/poultry-health/medications/adjustments').send(posAdj)).status).toBe(201);
    expect((await mgrAgent.post('/api/poultry-health/medications/adjustments').send(posAdj)).status).toBe(200);

    const negAdj = {
      medicationId: med2Id,
      batchId: b2Id,
      direction: 'NEGATIVE',
      quantity: 10,
      movementDate: '2026-12-13',
      reason: 'Spillage -10',
      idempotencyKey: 'sc-c-adj-neg',
    };
    expect((await mgrAgent.post('/api/poultry-health/medications/adjustments').send(negAdj)).status).toBe(201);
    expect((await mgrAgent.post('/api/poultry-health/medications/adjustments').send(negAdj)).status).toBe(200);

    // Scenario E: Reconciliation balanced -> deliberate mismatch -> detected without silent repair
    const reconOk = await adminAgent.post('/api/poultry-health/medications/reconcile').send({});
    expect(reconOk.status).toBe(200);
    expect(reconOk.body.ok).toBe(true);
    expect(reconOk.body.mismatches).toEqual([]);

    await prisma.medicationBatch.update({ where: { id: b2Id }, data: { currentQuantityUnits: 777 } });
    const reconFail = await adminAgent.post('/api/poultry-health/medications/reconcile').send({});
    expect(reconFail.status).toBe(200);
    expect(reconFail.body.ok).toBe(false);
    expect(reconFail.body.mismatches.length).toBe(1);
    expect(reconFail.body.mismatches[0].storedBalanceUnits).toBe(777);
    expect(reconFail.body.mismatches[0].ledgerBalanceUnits).toBe(100);
    // Not silently repaired!
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: b2Id } })).currentQuantityUnits).toBe(777);
  });

  it('enforces 6-role RBAC on medication inventory and reconciliation', async () => {
    const { email: mgrEmail } = await makeUser({ role: 'MANAGER' });
    const { email: workerEmail } = await makeUser({ role: 'WORKER' });
    const { email: dispEmail } = await makeUser({ role: 'DISPATCHER' });
    const { email: driverEmail } = await makeUser({ role: 'DRIVER' });
    const { email: custEmail } = await makeUser({ role: 'CUSTOMER' });

    const mgrAgent = await signInAgent(mgrEmail);
    expect((await mgrAgent.post('/api/poultry-health/medications/reconcile').send({})).status).toBe(403);

    const workerAgent = await signInAgent(workerEmail);
    expect((await workerAgent.get('/api/poultry-health/medications')).status).toBe(200);
    expect((await workerAgent.get('/api/poultry-health/medications/summary')).status).toBe(200);
    expect((await workerAgent.get('/api/poultry-health/medications/movements')).status).toBe(200);
    expect((await workerAgent.post('/api/poultry-health/medications').send({})).status).toBe(403);

    for (const em of [dispEmail, driverEmail, custEmail]) {
      const ag = await signInAgent(em);
      expect((await ag.get('/api/poultry-health/medications')).status).toBe(403);
      expect((await ag.get('/api/poultry-health/medications/summary')).status).toBe(403);
    }
  });

  it('covers remediation integrity cases: overflow, rollback, conflicting expiry, receipt reversal, inactive adjustments, and active-only expiry alerts', async () => {
    const { user: admin, email } = await makeUser({ role: 'ADMIN' });
    const agent = await signInAgent(email);

    const medRes = await agent.post('/api/poultry-health/medications').send({
      code: 'REM-LIQ',
      name: 'Remediation Liquid',
      activeIngredient: 'Sulfa',
      productType: 'ANTIBIOTIC',
      formulation: 'LIQUID',
      baseUnit: 'ML',
    });
    const medId = medRes.body.medication.id;

    // 1. Overflow after unit conversion (100,000 L = 100,000,000 ML > 10,000,000) leaves zero partial records
    const overflowRec = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-OVF',
      expiryDate: '2027-12-31',
      quantity: 100_000,
      unit: 'L',
      movementDate: '2026-12-13',
      idempotencyKey: 'rem-ovf-1',
    });
    expect(overflowRec.status).toBe(400);
    expect(await prisma.medicationBatch.count({ where: { medicationId: medId } })).toBe(0);
    expect((await prisma.medication.findUniqueOrThrow({ where: { id: medId } })).currentStockUnits).toBe(0);

    // 2. Receive 100 ML into B-REM-1, then reject conflicting-expiry receipt (409)
    const rec1 = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-REM-1',
      expiryDate: '2027-06-30',
      quantity: 100,
      unit: 'ML',
      movementDate: '2026-12-13',
      idempotencyKey: 'rem-rec-1',
    });
    expect(rec1.status).toBe(201);
    const batchId = rec1.body.movement.batchId;

    const conflictExp = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-REM-1',
      expiryDate: '2028-01-01',
      quantity: 50,
      unit: 'ML',
      movementDate: '2026-12-13',
      idempotencyKey: 'rem-rec-conflict',
    });
    expect(conflictExp.status).toBe(409);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batchId } })).currentQuantityUnits).toBe(100);

    // 3. Receipt reversal blocked when partial stock already issued (negative-stock guard)
    await agent.post('/api/poultry-health/medications/issues').send({
      medicationId: medId,
      batchId,
      quantity: 40,
      movementDate: '2026-12-13',
      reason: 'Issue 40 ML',
      idempotencyKey: 'rem-iss-40',
    });
    const badRev = await agent
      .post(`/api/poultry-health/medications/movements/${rec1.body.movement.id}/reverse`)
      .send({ reason: 'Try underflow reversal', idempotencyKey: 'rem-rev-underflow' });
    expect(badRev.status).toBe(400);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: batchId } })).currentQuantityUnits).toBe(60);

    // 4. Full receipt reversal succeeds on a fresh receipt when full stock remains
    const rec2 = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-REM-2',
      expiryDate: '2027-06-30',
      quantity: 200,
      unit: 'ML',
      movementDate: '2026-12-13',
      idempotencyKey: 'rem-rec-2',
    });
    const revOk = await agent
      .post(`/api/poultry-health/medications/movements/${rec2.body.movement.id}/reverse`)
      .send({ reason: 'Reverse full receipt', idempotencyKey: 'rem-rev-ok' });
    expect(revOk.status).toBe(201);
    expect((await prisma.medicationBatch.findUniqueOrThrow({ where: { id: rec2.body.movement.batchId } })).currentQuantityUnits).toBe(0);

    // 5. Simulated transaction rollback on receipt leaves no partial records
    const origTx = prisma.$transaction.bind(prisma);
    const txSpy = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('Simulated tx failure'));
    const failedRec = await agent.post('/api/poultry-health/medications/receipts').send({
      medicationId: medId,
      batchNumber: 'B-ROLLBACK',
      expiryDate: '2027-12-31',
      quantity: 50,
      unit: 'ML',
      movementDate: '2026-12-13',
      idempotencyKey: 'rem-rec-rollback',
    });
    expect(failedRec.status).toBe(500);
    txSpy.mockRestore();
    void origTx;
    expect(await prisma.medicationBatch.findFirst({ where: { batchNumber: 'B-ROLLBACK' } })).toBeNull();

    // 6. Deactivate medication -> positive & negative adjustments rejected (400) + excluded from operational expiryAlerts
    await prisma.medicationBatch.create({
      data: {
        medicationId: medId,
        batchNumber: 'B-EXPIRED-INACT',
        expiryDate: new Date('2026-12-01T00:00:00.000Z'),
        initialQuantityUnits: 10,
        currentQuantityUnits: 10,
        receivedDate: new Date('2026-11-01T00:00:00.000Z'),
        createdById: admin.id,
      },
    });
    await prisma.medication.update({ where: { id: medId }, data: { isActive: false, currentStockUnits: 70 } });

    const posInact = await agent.post('/api/poultry-health/medications/adjustments').send({
      medicationId: medId,
      batchId,
      direction: 'POSITIVE',
      quantity: 10,
      movementDate: '2026-12-13',
      reason: 'Inactive pos attempt',
      idempotencyKey: 'rem-adj-inact-pos',
    });
    expect(posInact.status).toBe(400);

    const negInact = await agent.post('/api/poultry-health/medications/adjustments').send({
      medicationId: medId,
      batchId,
      direction: 'NEGATIVE',
      quantity: 10,
      movementDate: '2026-12-13',
      reason: 'Inactive neg attempt',
      idempotencyKey: 'rem-adj-inact-neg',
    });
    expect(negInact.status).toBe(400);

    // Operational summary excludes inactive medication's expired batch, while detail view preserves it
    const summaryRes = await agent.get('/api/poultry-health/medications/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.expiryAlerts.some((a: { medicationId: number }) => a.medicationId === medId)).toBe(false);

    const detailRes = await agent.get(`/api/poultry-health/medications/${medId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.batches.some((b: { batchNumber: string }) => b.batchNumber === 'B-EXPIRED-INACT')).toBe(true);
  });
});
