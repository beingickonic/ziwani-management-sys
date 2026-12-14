import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { HealthPage } from './HealthPage';
import { flocksService } from '../services/flocks';
import { poultryHealthService } from '../services/poultryHealth';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => useAuthMock(),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter>
          <HealthPage />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const sampleSummary = {
  generatedAt: '2026-12-13T00:00:00.000Z',
  periodDays: 14,
  openIncidentsCount: 1,
  monitoringIncidentsCount: 0,
  resolvedIncidentsCount: 0,
  criticalHighIncidentsCount: 1,
  pendingFollowUpsCount: 1,
  mortalityInPeriod: 3,
  recentIncidents: [
    {
      id: 1,
      reference: 'INC-20261213-A1B2',
      flockId: 1,
      flockReference: 'FLK-1',
      flockName: 'Isa Brown',
      houseId: 1,
      houseCode: 'H-1',
      houseName: 'Layer House 1',
      incidentDate: '2026-12-13',
      title: 'Respiratory signs',
      observedSymptoms: 'Sneezing',
      suspectedCondition: 'Coryza',
      confirmedDiagnosis: null,
      severity: 'HIGH' as const,
      status: 'OPEN' as const,
      affectedCount: 10,
      followUpDate: '2026-12-15',
      followUpStatus: 'SCHEDULED' as const,
      resolutionNotes: null,
      resolvedAt: null,
      recordedById: 1,
      recordedByName: 'Farm Manager',
      createdAt: '2026-12-13T00:00:00.000Z',
      updatedAt: '2026-12-13T00:00:00.000Z',
    },
  ],
  recentObservations: [],
  upcomingFollowUps: [],
};

describe('HealthPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(poultryHealthService, 'summary').mockResolvedValue(sampleSummary);
    vi.spyOn(poultryHealthService, 'listIncidents').mockResolvedValue({
      items: sampleSummary.recentIncidents,
      total: 1,
      page: 1,
      pageSize: 20,
    });
    vi.spyOn(poultryHealthService, 'listObservations').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    vi.spyOn(poultryHealthService, 'listConsultations').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 100,
    });
    vi.spyOn(poultryHealthService, 'vaccinationSummary').mockResolvedValue({
      generatedAt: '2026-12-13T00:00:00.000Z',
      upcomingCount: 1,
      overdueCount: 0,
      postponedCount: 0,
      completedRecentCount: 0,
      upcomingSchedules: [],
      overdueSchedules: [],
      postponedSchedules: [],
      recentRecords: [],
    });
    vi.spyOn(poultryHealthService, 'listVaccines').mockResolvedValue([]);
    vi.spyOn(poultryHealthService, 'listVaccinationSchedules').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(poultryHealthService, 'listVaccinationRecords').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
    vi.spyOn(poultryHealthService, 'medicationSummary').mockResolvedValue({
      generatedAt: '2026-12-13T00:00:00.000Z',
      nearExpiryDays: 30,
      activeMedicationsCount: 1,
      availableBatchesCount: 1,
      lowStockMedicationsCount: 0,
      expiredBatchesCount: 0,
      nearExpiryBatchesCount: 0,
      lowStockAlerts: [],
      expiryAlerts: [],
      recentMovements: [],
    });
    vi.spyOn(poultryHealthService, 'listMedications').mockResolvedValue([]);
    vi.spyOn(poultryHealthService, 'listMedicationMovements').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });
  });

  it('renders live overview KPIs and tabs for MANAGER', async () => {
    useAuthMock.mockReturnValue({ user: { id: 2, role: 'MANAGER', fullName: 'Manager' } });
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Open incidents')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Report incident/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Log vet consultation/i })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Incidents' }));
    await waitFor(() => {
      expect(screen.getAllByText('INC-20261213-A1B2').length).toBeGreaterThan(0);
    });

    await user.click(screen.getByRole('tab', { name: 'Vaccinations' }));
    await waitFor(() => {
      expect(screen.getByText('Upcoming schedules')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Add vaccine/i })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Medication inventory' }));
    await waitFor(() => {
      expect(screen.getByText('Active medications')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Add medication/i })).toBeInTheDocument();
  });

  it('hides mutation controls for WORKER (read-only)', async () => {
    useAuthMock.mockReturnValue({ user: { id: 3, role: 'WORKER', fullName: 'Worker' } });
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Open incidents')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Report incident/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Log vet consultation/i })).not.toBeInTheDocument();
  });

  it('renders the Treatments tab with create action for MANAGER and read-only for WORKER', async () => {
    vi.spyOn(poultryHealthService, 'summary').mockResolvedValue(sampleSummary);
    vi.spyOn(poultryHealthService, 'listIncidents').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
    });
    vi.spyOn(poultryHealthService, 'listTreatments').mockResolvedValue({
      items: [
        {
          id: 1,
          reference: 'TRT-20261213-ABCD',
          flockId: 1,
          flockReference: 'FLK-1',
          flockName: 'Layer A',
          houseId: 1,
          houseCode: 'H-1',
          houseName: 'House 1',
          incidentId: null,
          incidentReference: null,
          incidentTitle: null,
          consultationId: null,
          consultationVetName: null,
          medicationId: 1,
          medicationCode: 'AMX-50',
          medicationName: 'Amoxicillin 50%',
          medicationBaseUnit: 'G',
          reason: 'Respiratory follow-up',
          vetInstructionSource: 'Dr. Kamau Rx #108',
          prescribingVet: 'Dr. Kamau',
          startDate: '2026-12-13',
          endDate: '2026-12-18',
          dosageInstructions: '1 g / 2 L',
          administrationMethod: 'Drinking water',
          frequency: 'Daily',
          responsibleUserId: 1,
          responsibleUserName: 'Manager User',
          status: 'PLANNED',
          statusReason: null,
          notes: null,
          recordedById: 1,
          recordedByName: 'Manager User',
          createdAt: '2026-12-13T08:00:00.000Z',
          updatedAt: '2026-12-13T08:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 15,
    });
    vi.spyOn(poultryHealthService, 'listMedications').mockResolvedValue([]);
    vi.spyOn(flocksService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 100 });

    const user = userEvent.setup();
    useAuthMock.mockReturnValue({
      user: { id: 1, email: 'mgr@ziwani.local', fullName: 'Manager User', role: 'MANAGER', status: 'ACTIVE' },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: 'Treatments' }));
    expect((await screen.findAllByText('TRT-20261213-ABCD')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /New treatment plan/i })).toBeInTheDocument();

    cleanup();
    useAuthMock.mockReturnValue({
      user: { id: 2, email: 'wrk@ziwani.local', fullName: 'Worker User', role: 'WORKER', status: 'ACTIVE' },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: 'Treatments' }));
    expect(await screen.findByRole('heading', { name: 'Treatment plans' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New treatment plan/i })).not.toBeInTheDocument();
  });

  it('renders Withdrawals tab with overview, filtering, eligibility checker, detail/amend/clear, and WORKER read-only', async () => {
    const sampleEggWithdrawal = {
      id: 10,
      flockId: 1,
      flockReference: 'FLK-1',
      flockName: 'Isa Brown',
      treatmentId: 1,
      treatmentReference: 'TRT-1',
      administrationId: 5,
      administrationDate: '2026-12-01',
      medicationId: 1,
      medicationCode: 'OXY-20',
      medicationName: 'Oxytet 20%',
      restrictionType: 'EGG' as const,
      withdrawalDays: 7,
      restrictionEndDate: '2026-12-08',
      instructionSource: 'Dr. Kamau Rx #301',
      prescribingVet: 'Dr. Kamau',
      startDate: '2026-12-01',
      lastAdministrationDate: '2026-12-01',
      eggWithdrawalDays: 7,
      meatWithdrawalDays: 0,
      eggRestrictionEndDate: '2026-12-08',
      meatRestrictionEndDate: null,
      vetInstructions: '7 days egg hold',
      responsibleUserId: 1,
      responsibleUserName: 'Manager User',
      status: 'ACTIVE' as const,
      supersedesRestrictionId: null,
      amendmentReason: null,
      clearedAt: null,
      clearedById: null,
      clearedByName: null,
      clearanceReason: null,
      clearanceEvidenceSource: null,
      notes: null,
      recordedById: 1,
      recordedByName: 'Manager User',
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
    };

    vi.spyOn(poultryHealthService, 'summary').mockResolvedValue(sampleSummary);
    vi.spyOn(poultryHealthService, 'listIncidents').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    vi.spyOn(poultryHealthService, 'listMedications').mockResolvedValue([]);
    vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [
        {
          id: 1,
          reference: 'FLK-1',
          name: 'Isa Brown',
          poultryType: 'LAYER',
          breed: null,
          purpose: 'EGG_PRODUCTION',
          initialPopulation: 500,
          currentPopulation: 500,
          arrivalDate: '2026-10-01',
          sourceName: null,
          houseId: 1,
          houseCode: 'H-1',
          houseName: 'House 1',
          status: 'ACTIVE',
          closedAt: null,
          notes: null,
          createdAt: '2026-10-01T00:00:00.000Z',
          updatedAt: '2026-10-01T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 100,
    });
    vi.spyOn(poultryHealthService, 'listWithdrawals').mockResolvedValue({
      items: [sampleEggWithdrawal],
      total: 1,
      page: 1,
      pageSize: 15,
    });
    vi.spyOn(poultryHealthService, 'getWithdrawal').mockResolvedValue(sampleEggWithdrawal);
    const eligSpy = vi.spyOn(poultryHealthService, 'checkWithdrawalEligibility').mockResolvedValue({
      eligible: false,
      flockId: 1,
      flockReference: 'FLK-1',
      restrictionType: 'EGG',
      checkDate: '2026-12-05',
      blockingRestrictions: [sampleEggWithdrawal],
      explanation: 'Flock FLK-1 is under 1 active EGG withdrawal restriction(s) on 2026-12-05.',
    });

    const user = userEvent.setup();
    useAuthMock.mockReturnValue({
      user: { id: 1, email: 'mgr@ziwani.local', fullName: 'Manager User', role: 'MANAGER', status: 'ACTIVE' },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: 'Withdrawals' }));
    expect((await screen.findAllByText(/OXY-20 — Oxytet 20%/)).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /New withdrawal restriction/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Check eligibility/i }));
    await waitFor(() => expect(eligSpy).toHaveBeenCalled());
    expect(await screen.findByText(/Flock FLK-1 is under 1 active EGG withdrawal/i)).toBeInTheDocument();

    // Open detail modal -> MANAGER sees Amend & Clear
    await user.click(screen.getAllByRole('button', { name: 'View' })[0]!);
    expect(await screen.findByRole('button', { name: 'Amend restriction' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear restriction' })).toBeInTheDocument();

    // WORKER sees read-only Withdrawals tab
    cleanup();
    useAuthMock.mockReturnValue({
      user: { id: 2, email: 'wrk@ziwani.local', fullName: 'Worker User', role: 'WORKER', status: 'ACTIVE' },
    });
    renderPage();
    await user.click(await screen.findByRole('tab', { name: 'Withdrawals' }));
    expect(await screen.findByRole('heading', { name: 'Withdrawal restrictions' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New withdrawal restriction/i })).not.toBeInTheDocument();
  });
});
