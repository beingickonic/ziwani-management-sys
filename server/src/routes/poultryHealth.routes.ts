import {
  adjustMedicationStockSchema,
  amendWithdrawalRestrictionSchema,
  clearWithdrawalRestrictionSchema,
  createHealthIncidentSchema,
  createHealthObservationSchema,
  createMedicationSchema,
  createTreatmentSchema,
  createVaccinationScheduleSchema,
  createVaccineSchema,
  createVeterinaryConsultationSchema,
  createWithdrawalRestrictionSchema,
  healthIncidentListQuerySchema,
  healthObservationListQuerySchema,
  issueMedicationStockSchema,
  medicationListQuerySchema,
  medicationMovementListQuerySchema,
  medicationSummaryQuerySchema,
  poultryHealthSummaryQuerySchema,
  receiveMedicationStockSchema,
  recordTreatmentAdministrationSchema,
  recordVaccinationSchema,
  reverseMedicationMovementSchema,
  treatmentListQuerySchema,
  treatmentSummaryQuerySchema,
  updateHealthIncidentSchema,
  updateHealthObservationSchema,
  updateMedicationSchema,
  updateTreatmentSchema,
  updateTreatmentStatusSchema,
  updateVaccinationScheduleSchema,
  updateVaccinationScheduleStatusSchema,
  updateVaccineSchema,
  updateVeterinaryConsultationSchema,
  vaccinationRecordListQuerySchema,
  vaccinationScheduleListQuerySchema,
  vaccineListQuerySchema,
  veterinaryConsultationListQuerySchema,
  withdrawalEligibilityQuerySchema,
  withdrawalListQuerySchema,
  withdrawalSummaryQuerySchema,
} from '@ziwani/shared';
import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/asyncHandler';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  adjustMedicationStock,
  createMedication,
  getMedicationById,
  getMedicationInventorySummary,
  issueMedicationStock,
  listMedicationBatches,
  listMedicationMovements,
  listMedications,
  receiveMedicationStock,
  reconcileMedicationBalances,
  reverseMedicationMovement,
  updateMedication,
} from '../services/medication.service';
import {
  createHealthIncident,
  createHealthObservation,
  createVeterinaryConsultation,
  getHealthIncidentById,
  getPoultryHealthSummary,
  listHealthIncidents,
  listHealthObservations,
  listVeterinaryConsultations,
  updateHealthIncident,
  updateHealthObservation,
  updateVeterinaryConsultation,
} from '../services/poultryHealth.service';
import {
  createTreatment,
  getTreatmentById,
  getTreatmentSummary,
  listTreatmentAdministrations,
  listTreatmentEvents,
  listTreatments,
  recordTreatmentAdministration,
  updateTreatment,
  updateTreatmentStatus,
} from '../services/treatment.service';
import {
  createVaccinationSchedule,
  createVaccine,
  getVaccinationSummary,
  listVaccinationRecords,
  listVaccinationSchedules,
  listVaccines,
  recordVaccination,
  syncVaccinationReminders,
  updateVaccinationSchedule,
  updateVaccinationScheduleStatus,
  updateVaccine,
} from '../services/vaccination.service';
import {
  amendWithdrawalRestriction,
  checkFlockWithdrawalEligibility,
  clearWithdrawalRestriction,
  createWithdrawalRestrictions,
  getWithdrawalById,
  getWithdrawalSummary,
  listWithdrawals,
} from '../services/withdrawal.service';

export const poultryHealthRouter = Router();

poultryHealthRouter.use(requireAuth);

const idParam = z.coerce.number().int().positive('Invalid ID.');

poultryHealthRouter.get(
  '/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const { days } = poultryHealthSummaryQuerySchema.parse(req.query);
    res.json(await getPoultryHealthSummary(days));
  }),
);

poultryHealthRouter.get(
  '/incidents',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = healthIncidentListQuerySchema.parse(req.query);
    res.json(await listHealthIncidents(query));
  }),
);

poultryHealthRouter.get(
  '/incidents/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json(await getHealthIncidentById(id, req.auth!.user.role));
  }),
);

poultryHealthRouter.post(
  '/incidents',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createHealthIncidentSchema.parse(req.body);
    const incident = await createHealthIncident(input, req.auth!.user.id, req.ip);
    res.status(201).json({ incident });
  }),
);

poultryHealthRouter.patch(
  '/incidents/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateHealthIncidentSchema.parse(req.body);
    const incident = await updateHealthIncident(id, input, req.auth!.user.id, req.ip);
    res.json({ incident });
  }),
);

poultryHealthRouter.get(
  '/observations',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = healthObservationListQuerySchema.parse(req.query);
    res.json(await listHealthObservations(query));
  }),
);

poultryHealthRouter.post(
  '/incidents/:id/observations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const incidentId = idParam.parse(req.params.id);
    const input = createHealthObservationSchema.parse(req.body);
    const observation = await createHealthObservation(incidentId, input, req.auth!.user.id, req.ip);
    res.status(201).json({ observation });
  }),
);

poultryHealthRouter.patch(
  '/observations/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateHealthObservationSchema.parse(req.body);
    const observation = await updateHealthObservation(id, input, req.auth!.user.id, req.ip);
    res.json({ observation });
  }),
);

poultryHealthRouter.get(
  '/consultations',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = veterinaryConsultationListQuerySchema.parse(req.query);
    res.json(await listVeterinaryConsultations(query, req.auth!.user.role));
  }),
);

poultryHealthRouter.post(
  '/consultations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createVeterinaryConsultationSchema.parse(req.body);
    const consultation = await createVeterinaryConsultation(input, req.auth!.user.id, req.ip);
    res.status(201).json({ consultation });
  }),
);

poultryHealthRouter.patch(
  '/consultations/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateVeterinaryConsultationSchema.parse(req.body);
    const consultation = await updateVeterinaryConsultation(id, input, req.auth!.user.id, req.ip);
    res.json({ consultation });
  }),
);

// ─── Phase 3C.3: Vaccination Management ───

poultryHealthRouter.get(
  '/vaccines',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = vaccineListQuerySchema.parse(req.query);
    res.json({ vaccines: await listVaccines(query) });
  }),
);

poultryHealthRouter.post(
  '/vaccines',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createVaccineSchema.parse(req.body);
    const vaccine = await createVaccine(input, req.auth!.user.id, req.ip);
    res.status(201).json({ vaccine });
  }),
);

poultryHealthRouter.patch(
  '/vaccines/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateVaccineSchema.parse(req.body);
    const vaccine = await updateVaccine(id, input, req.auth!.user.id, req.ip);
    res.json({ vaccine });
  }),
);

poultryHealthRouter.get(
  '/vaccination-schedules',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = vaccinationScheduleListQuerySchema.parse(req.query);
    res.json(await listVaccinationSchedules(query));
  }),
);

poultryHealthRouter.post(
  '/vaccination-schedules',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createVaccinationScheduleSchema.parse(req.body);
    const schedule = await createVaccinationSchedule(input, req.auth!.user.id, req.ip);
    res.status(201).json({ schedule });
  }),
);

poultryHealthRouter.patch(
  '/vaccination-schedules/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateVaccinationScheduleSchema.parse(req.body);
    const schedule = await updateVaccinationSchedule(id, input, req.auth!.user.id, req.ip);
    res.json({ schedule });
  }),
);

poultryHealthRouter.patch(
  '/vaccination-schedules/:id/status',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateVaccinationScheduleStatusSchema.parse(req.body);
    const schedule = await updateVaccinationScheduleStatus(id, input, req.auth!.user.id, req.ip);
    res.json({ schedule });
  }),
);

poultryHealthRouter.get(
  '/vaccinations/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (_req, res) => {
    res.json(await getVaccinationSummary());
  }),
);

poultryHealthRouter.post(
  '/vaccinations/reminders/sync',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    res.json(await syncVaccinationReminders(req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.get(
  '/vaccinations',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = vaccinationRecordListQuerySchema.parse(req.query);
    res.json(await listVaccinationRecords(query));
  }),
);

poultryHealthRouter.post(
  '/vaccinations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = recordVaccinationSchema.parse(req.body);
    const result = await recordVaccination(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

// ─── Phase 3C.4: Medication Catalogue & Batch Inventory ───

poultryHealthRouter.get(
  '/medications/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const { nearExpiryDays } = medicationSummaryQuerySchema.parse(req.query);
    res.json(await getMedicationInventorySummary(nearExpiryDays));
  }),
);

poultryHealthRouter.get(
  '/medications/movements',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = medicationMovementListQuerySchema.parse(req.query);
    res.json(await listMedicationMovements(query));
  }),
);

poultryHealthRouter.post(
  '/medications/reconcile',
  requireRole('ADMIN'),
  asyncHandler(async (req, res) => {
    res.json(await reconcileMedicationBalances(req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.post(
  '/medications/receipts',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = receiveMedicationStockSchema.parse(req.body);
    const result = await receiveMedicationStock(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

poultryHealthRouter.post(
  '/medications/issues',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = issueMedicationStockSchema.parse(req.body);
    const result = await issueMedicationStock(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

poultryHealthRouter.post(
  '/medications/adjustments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = adjustMedicationStockSchema.parse(req.body);
    const result = await adjustMedicationStock(input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

poultryHealthRouter.post(
  '/medications/movements/:id/reverse',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = reverseMedicationMovementSchema.parse(req.body);
    const result = await reverseMedicationMovement(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

poultryHealthRouter.get(
  '/medications',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = medicationListQuerySchema.parse(req.query);
    res.json({ medications: await listMedications(query) });
  }),
);

poultryHealthRouter.post(
  '/medications',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createMedicationSchema.parse(req.body);
    const medication = await createMedication(input, req.auth!.user.id, req.ip);
    res.status(201).json({ medication });
  }),
);

poultryHealthRouter.get(
  '/medications/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const { nearExpiryDays } = medicationSummaryQuerySchema.parse(req.query);
    res.json(await getMedicationById(id, nearExpiryDays));
  }),
);

poultryHealthRouter.patch(
  '/medications/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateMedicationSchema.parse(req.body);
    const medication = await updateMedication(id, input, req.auth!.user.id, req.ip);
    res.json({ medication });
  }),
);

poultryHealthRouter.get(
  '/medications/:id/batches',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const { nearExpiryDays } = medicationSummaryQuerySchema.parse(req.query);
    res.json({ batches: await listMedicationBatches(id, nearExpiryDays) });
  }),
);

// ─── Treatments (Phase 3C.5.2) ─────────────────────────────────────────────────

poultryHealthRouter.get(
  '/treatments/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const { days } = treatmentSummaryQuerySchema.parse(req.query);
    res.json(await getTreatmentSummary(days));
  }),
);

poultryHealthRouter.get(
  '/treatments',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = treatmentListQuerySchema.parse(req.query);
    res.json(await listTreatments(query));
  }),
);

poultryHealthRouter.post(
  '/treatments',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createTreatmentSchema.parse(req.body);
    res.status(201).json(await createTreatment(input, req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.get(
  '/treatments/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json(await getTreatmentById(id));
  }),
);

poultryHealthRouter.get(
  '/treatments/:id/history',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ events: await listTreatmentEvents(id) });
  }),
);

poultryHealthRouter.patch(
  '/treatments/:id',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateTreatmentSchema.parse(req.body);
    res.json(await updateTreatment(id, input, req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.patch(
  '/treatments/:id/status',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = updateTreatmentStatusSchema.parse(req.body);
    res.json(await updateTreatmentStatus(id, input, req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.get(
  '/treatments/:id/administrations',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json({ administrations: await listTreatmentAdministrations(id) });
  }),
);

poultryHealthRouter.post(
  '/treatments/:id/administrations',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = recordTreatmentAdministrationSchema.parse(req.body);
    const result = await recordTreatmentAdministration(id, input, req.auth!.user.id, req.ip);
    res.status(result.deduplicated ? 200 : 201).json(result);
  }),
);

// ─── Withdrawal Restrictions (Phase 3C.5.4B) ───────────────────────────────────

poultryHealthRouter.get(
  '/withdrawals/eligibility',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const { flockId, restrictionType, checkDate } = withdrawalEligibilityQuerySchema.parse(req.query);
    res.json(await checkFlockWithdrawalEligibility(flockId, restrictionType, checkDate));
  }),
);

poultryHealthRouter.get(
  '/withdrawals/summary',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const { expiringSoonDays } = withdrawalSummaryQuerySchema.parse(req.query);
    res.json(await getWithdrawalSummary(expiringSoonDays));
  }),
);

poultryHealthRouter.get(
  '/withdrawals',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const query = withdrawalListQuerySchema.parse(req.query);
    res.json(await listWithdrawals(query));
  }),
);

poultryHealthRouter.post(
  '/withdrawals',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const input = createWithdrawalRestrictionSchema.parse(req.body);
    const result = await createWithdrawalRestrictions(input, req.auth!.user.id, req.ip);
    res.status(result.zeroDaySkipped ? 200 : 201).json(result);
  }),
);

poultryHealthRouter.get(
  '/withdrawals/:id',
  requireRole('ADMIN', 'MANAGER', 'WORKER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    res.json(await getWithdrawalById(id));
  }),
);

poultryHealthRouter.patch(
  '/withdrawals/:id/amend',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = amendWithdrawalRestrictionSchema.parse(req.body);
    res.json(await amendWithdrawalRestriction(id, input, req.auth!.user.id, req.ip));
  }),
);

poultryHealthRouter.post(
  '/withdrawals/:id/clear',
  requireRole('ADMIN', 'MANAGER'),
  asyncHandler(async (req, res) => {
    const id = idParam.parse(req.params.id);
    const input = clearWithdrawalRestrictionSchema.parse(req.body);
    res.json(await clearWithdrawalRestriction(id, input, req.auth!.user.id, req.ip));
  }),
);
