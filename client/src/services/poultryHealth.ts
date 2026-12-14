import type {
  AdjustMedicationStockInput,
  AmendWithdrawalRestrictionInput,
  ClearWithdrawalRestrictionInput,
  CreateHealthIncidentInput,
  CreateHealthObservationInput,
  CreateMedicationInput,
  CreateTreatmentInput,
  CreateVaccinationScheduleInput,
  CreateVaccineInput,
  CreateVeterinaryConsultationInput,
  CreateWithdrawalRestrictionInput,
  HealthIncidentDetail,
  HealthIncidentItem,
  HealthIncidentListQuery,
  HealthObservationItem,
  HealthObservationListQuery,
  IssueMedicationStockInput,
  MedicationBatchItem,
  MedicationInventorySummary,
  MedicationItem,
  MedicationListQuery,
  MedicationMovementListQuery,
  MedicationReconciliationReport,
  MedicationStockMovementItem,
  PaginatedResult,
  PoultryHealthSummary,
  ReceiveMedicationStockInput,
  RecordTreatmentAdministrationInput,
  RecordVaccinationInput,
  ReverseMedicationMovementInput,
  TreatmentAdministrationItem,
  TreatmentDetail,
  TreatmentItem,
  TreatmentLifecycleEventItem,
  TreatmentListQuery,
  UpdateHealthIncidentInput,
  UpdateHealthObservationInput,
  UpdateMedicationInput,
  UpdateTreatmentInput,
  UpdateTreatmentStatusInput,
  UpdateVaccinationScheduleInput,
  UpdateVaccinationScheduleStatusInput,
  UpdateVaccineInput,
  UpdateVeterinaryConsultationInput,
  VaccinationRecordItem,
  VaccinationRecordListQuery,
  VaccinationScheduleItem,
  VaccinationScheduleListQuery,
  VaccinationSummary,
  VaccineItem,
  VaccineListQuery,
  VeterinaryConsultationItem,
  VeterinaryConsultationListQuery,
  WithdrawalEligibilityResult,
  WithdrawalListQuery,
  WithdrawalRestrictionItem,
  WithdrawalRestrictionType,
} from '@ziwani/shared';
import { api } from '../lib/api';

function toQuery(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const poultryHealthService = {
  summary: (days = 14) =>
    api<PoultryHealthSummary>(`/api/poultry-health/summary${toQuery({ days })}`),

  listIncidents: (q: Partial<HealthIncidentListQuery> = {}) =>
    api<PaginatedResult<HealthIncidentItem>>(`/api/poultry-health/incidents${toQuery(q)}`),

  getIncident: (id: number) =>
    api<HealthIncidentDetail>(`/api/poultry-health/incidents/${id}`),

  createIncident: (input: CreateHealthIncidentInput) =>
    api<{ incident: HealthIncidentItem }>('/api/poultry-health/incidents', {
      method: 'POST',
      body: input,
    }).then((r) => r.incident),

  updateIncident: (id: number, input: UpdateHealthIncidentInput) =>
    api<{ incident: HealthIncidentItem }>(`/api/poultry-health/incidents/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.incident),

  listObservations: (q: Partial<HealthObservationListQuery> = {}) =>
    api<PaginatedResult<HealthObservationItem>>(`/api/poultry-health/observations${toQuery(q)}`),

  createObservation: (incidentId: number, input: CreateHealthObservationInput) =>
    api<{ observation: HealthObservationItem }>(`/api/poultry-health/incidents/${incidentId}/observations`, {
      method: 'POST',
      body: input,
    }).then((r) => r.observation),

  updateObservation: (id: number, input: UpdateHealthObservationInput) =>
    api<{ observation: HealthObservationItem }>(`/api/poultry-health/observations/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.observation),

  listConsultations: (q: Partial<VeterinaryConsultationListQuery> = {}) =>
    api<PaginatedResult<VeterinaryConsultationItem>>(`/api/poultry-health/consultations${toQuery(q)}`),

  createConsultation: (input: CreateVeterinaryConsultationInput) =>
    api<{ consultation: VeterinaryConsultationItem }>('/api/poultry-health/consultations', {
      method: 'POST',
      body: input,
    }).then((r) => r.consultation),

  updateConsultation: (id: number, input: UpdateVeterinaryConsultationInput) =>
    api<{ consultation: VeterinaryConsultationItem }>(`/api/poultry-health/consultations/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.consultation),

  listVaccines: (q: Partial<VaccineListQuery> = {}) =>
    api<{ vaccines: VaccineItem[] }>(
      `/api/poultry-health/vaccines${toQuery({
        search: q.search,
        targetPoultryType: q.targetPoultryType,
        isActive: q.isActive !== undefined ? String(q.isActive) : undefined,
      })}`,
    ).then((r) => r.vaccines),

  createVaccine: (input: CreateVaccineInput) =>
    api<{ vaccine: VaccineItem }>('/api/poultry-health/vaccines', {
      method: 'POST',
      body: input,
    }).then((r) => r.vaccine),

  updateVaccine: (id: number, input: UpdateVaccineInput) =>
    api<{ vaccine: VaccineItem }>(`/api/poultry-health/vaccines/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.vaccine),

  listVaccinationSchedules: (q: Partial<VaccinationScheduleListQuery> = {}) =>
    api<PaginatedResult<VaccinationScheduleItem>>(
      `/api/poultry-health/vaccination-schedules${toQuery({
        flockId: q.flockId,
        vaccineId: q.vaccineId,
        status: q.status,
        overdueOnly: q.overdueOnly !== undefined ? String(q.overdueOnly) : undefined,
        page: q.page,
        pageSize: q.pageSize,
      })}`,
    ),

  createVaccinationSchedule: (input: CreateVaccinationScheduleInput) =>
    api<{ schedule: VaccinationScheduleItem }>('/api/poultry-health/vaccination-schedules', {
      method: 'POST',
      body: input,
    }).then((r) => r.schedule),

  updateVaccinationSchedule: (id: number, input: UpdateVaccinationScheduleInput) =>
    api<{ schedule: VaccinationScheduleItem }>(`/api/poultry-health/vaccination-schedules/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.schedule),

  updateVaccinationScheduleStatus: (id: number, input: UpdateVaccinationScheduleStatusInput) =>
    api<{ schedule: VaccinationScheduleItem }>(`/api/poultry-health/vaccination-schedules/${id}/status`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.schedule),

  vaccinationSummary: () =>
    api<VaccinationSummary>('/api/poultry-health/vaccinations/summary'),

  syncVaccinationReminders: () =>
    api<{ createdCount: number }>('/api/poultry-health/vaccinations/reminders/sync', {
      method: 'POST',
      body: {},
    }),

  listVaccinationRecords: (q: Partial<VaccinationRecordListQuery> = {}) =>
    api<PaginatedResult<VaccinationRecordItem>>(`/api/poultry-health/vaccinations${toQuery(q)}`),

  recordVaccination: (input: RecordVaccinationInput) =>
    api<{ record: VaccinationRecordItem; deduplicated: boolean }>('/api/poultry-health/vaccinations', {
      method: 'POST',
      body: input,
    }),

  medicationSummary: (nearExpiryDays = 30) =>
    api<MedicationInventorySummary>(`/api/poultry-health/medications/summary${toQuery({ nearExpiryDays })}`),

  listMedications: (q: Partial<MedicationListQuery> = {}) =>
    api<{ medications: MedicationItem[] }>(
      `/api/poultry-health/medications${toQuery({
        search: q.search,
        productType: q.productType,
        isActive: q.isActive !== undefined ? String(q.isActive) : undefined,
        nearExpiryDays: q.nearExpiryDays,
      })}`,
    ).then((r) => r.medications),

  getMedication: (id: number, nearExpiryDays = 30) =>
    api<{ medication: MedicationItem; batches: MedicationBatchItem[] }>(
      `/api/poultry-health/medications/${id}${toQuery({ nearExpiryDays })}`,
    ),

  listMedicationBatches: (id: number, nearExpiryDays = 30) =>
    api<{ batches: MedicationBatchItem[] }>(
      `/api/poultry-health/medications/${id}/batches${toQuery({ nearExpiryDays })}`,
    ).then((r) => r.batches),

  createMedication: (input: CreateMedicationInput) =>
    api<{ medication: MedicationItem }>('/api/poultry-health/medications', {
      method: 'POST',
      body: input,
    }).then((r) => r.medication),

  updateMedication: (id: number, input: UpdateMedicationInput) =>
    api<{ medication: MedicationItem }>(`/api/poultry-health/medications/${id}`, {
      method: 'PATCH',
      body: input,
    }).then((r) => r.medication),

  receiveMedicationStock: (input: ReceiveMedicationStockInput) =>
    api<{ movement: MedicationStockMovementItem; deduplicated: boolean }>('/api/poultry-health/medications/receipts', {
      method: 'POST',
      body: input,
    }),

  issueMedicationStock: (input: IssueMedicationStockInput) =>
    api<{ movement: MedicationStockMovementItem; deduplicated: boolean }>('/api/poultry-health/medications/issues', {
      method: 'POST',
      body: input,
    }),

  adjustMedicationStock: (input: AdjustMedicationStockInput) =>
    api<{ movement: MedicationStockMovementItem; deduplicated: boolean }>(
      '/api/poultry-health/medications/adjustments',
      {
        method: 'POST',
        body: input,
      },
    ),

  reverseMedicationMovement: (id: number, input: ReverseMedicationMovementInput) =>
    api<{ movement: MedicationStockMovementItem; deduplicated: boolean }>(
      `/api/poultry-health/medications/movements/${id}/reverse`,
      {
        method: 'POST',
        body: input,
      },
    ),

  listMedicationMovements: (q: Partial<MedicationMovementListQuery> = {}) =>
    api<PaginatedResult<MedicationStockMovementItem>>(`/api/poultry-health/medications/movements${toQuery(q)}`),

  reconcileMedications: () =>
    api<MedicationReconciliationReport>('/api/poultry-health/medications/reconcile', {
      method: 'POST',
      body: {},
    }),

  listTreatments: (q: Partial<TreatmentListQuery> = {}) =>
    api<PaginatedResult<TreatmentItem>>(`/api/poultry-health/treatments${toQuery(q)}`),

  getTreatment: (id: number) => api<TreatmentDetail>(`/api/poultry-health/treatments/${id}`),

  listTreatmentHistory: (id: number) =>
    api<{ events: TreatmentLifecycleEventItem[] }>(`/api/poultry-health/treatments/${id}/history`).then(
      (r) => r.events,
    ),

  createTreatment: (input: CreateTreatmentInput) =>
    api<TreatmentItem>('/api/poultry-health/treatments', {
      method: 'POST',
      body: input,
    }),

  updateTreatment: (id: number, input: UpdateTreatmentInput) =>
    api<TreatmentItem>(`/api/poultry-health/treatments/${id}`, {
      method: 'PATCH',
      body: input,
    }),

  updateTreatmentStatus: (id: number, input: UpdateTreatmentStatusInput) =>
    api<TreatmentItem>(`/api/poultry-health/treatments/${id}/status`, {
      method: 'PATCH',
      body: input,
    }),

  listTreatmentAdministrations: (id: number) =>
    api<{ administrations: TreatmentAdministrationItem[] }>(
      `/api/poultry-health/treatments/${id}/administrations`,
    ).then((r) => r.administrations),

  recordTreatmentAdministration: (id: number, input: RecordTreatmentAdministrationInput) =>
    api<{ administration: TreatmentAdministrationItem; deduplicated: boolean }>(
      `/api/poultry-health/treatments/${id}/administrations`,
      {
        method: 'POST',
        body: input,
      },
    ),

  listWithdrawals: (q: Partial<WithdrawalListQuery> = {}) =>
    api<PaginatedResult<WithdrawalRestrictionItem>>(`/api/poultry-health/withdrawals${toQuery(q)}`),

  getWithdrawal: (id: number) => api<WithdrawalRestrictionItem>(`/api/poultry-health/withdrawals/${id}`),

  createWithdrawals: (input: CreateWithdrawalRestrictionInput) =>
    api<{ restrictions: WithdrawalRestrictionItem[]; zeroDaySkipped: boolean }>(
      '/api/poultry-health/withdrawals',
      {
        method: 'POST',
        body: input,
      },
    ),

  amendWithdrawal: (id: number, input: AmendWithdrawalRestrictionInput) =>
    api<WithdrawalRestrictionItem>(`/api/poultry-health/withdrawals/${id}/amend`, {
      method: 'PATCH',
      body: input,
    }),

  clearWithdrawal: (id: number, input: ClearWithdrawalRestrictionInput) =>
    api<WithdrawalRestrictionItem>(`/api/poultry-health/withdrawals/${id}/clear`, {
      method: 'POST',
      body: input,
    }),

  checkWithdrawalEligibility: (params: {
    flockId: number;
    restrictionType: WithdrawalRestrictionType;
    checkDate: string;
  }) =>
    api<WithdrawalEligibilityResult>(`/api/poultry-health/withdrawals/eligibility${toQuery(params)}`),
};
