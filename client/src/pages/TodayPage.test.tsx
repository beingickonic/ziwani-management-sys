import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FarmOverview, HealthOperationsDashboardSummary } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { auditService } from '../services/audit';
import { dashboardService } from '../services/dashboard';
import { eggsService } from '../services/eggs';
import { feedService } from '../services/feed';
import { TodayPage } from './TodayPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <TodayPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleFarmOverview: FarmOverview = {
  generatedAt: '2026-12-12T10:00:00.000Z',
  periodDays: 30,
  nearCapacityThresholdPct: 85,
  houses: {
    total: 2,
    active: 2,
    inactive: 0,
    maintenance: 0,
    occupiedHouses: 1,
    totalCapacity: 2000,
    occupiedCapacity: 900,
    availableCapacity: 1100,
  },
  flocks: {
    active: 1,
    completed: 0,
    closed: 0,
    activeInitialPopulation: 920,
    currentBirdPopulation: 900,
    byType: [{ poultryType: 'LAYER', flockCount: 1, birdCount: 900 }],
    byHouse: [{ houseId: 1, houseCode: 'LAY-01', houseName: 'North Layer 1', flockCount: 1, birdCount: 900 }],
  },
  population: {
    mortality: 20,
    additions: 0,
    adjustmentsNet: 0,
    transfers: 0,
    timeline: [{ date: '2026-12-12', mortality: 20, additions: 0, adjustmentsNet: 0 }],
  },
  houseOccupancy: [
    {
      houseId: 1,
      code: 'LAY-01',
      name: 'North Layer 1',
      status: 'ACTIVE',
      capacity: 1000,
      currentOccupancy: 900,
      availableCapacity: 100,
      occupancyPercent: 90,
      activeFlockCount: 1,
    },
  ],
  activeFlockList: [
    {
      id: 10,
      reference: 'FLK-2026-01',
      name: 'Isa Brown Batch A',
      poultryType: 'LAYER',
      currentPopulation: 900,
      houseId: 1,
      houseCode: 'LAY-01',
      houseName: 'North Layer 1',
      status: 'ACTIVE',
    },
  ],
  alerts: [
    {
      id: 'house-near-1',
      severity: 'warning',
      category: 'CAPACITY',
      title: 'House LAY-01 approaching capacity',
      message: 'LAY-01 (North Layer 1) is at 90% capacity (100 bird spaces remaining).',
      entityType: 'House',
      entityId: 1,
    },
  ],
  recentEvents: [
    {
      id: 1,
      flockId: 10,
      flockReference: 'FLK-2026-01',
      eventType: 'MORTALITY',
      quantityDelta: -20,
      populationBefore: 920,
      populationAfter: 900,
      fromHouseId: null,
      fromHouseCode: null,
      toHouseId: 1,
      toHouseCode: 'LAY-01',
      eventDate: '2026-12-12',
      reason: 'Heat stress',
      notes: null,
      recordedById: 1,
      recordedByName: 'Manager',
      createdAt: '2026-12-12T08:00:00.000Z',
    },
  ],
};

const emptyHealthOperations: HealthOperationsDashboardSummary = {
  generatedAt: '2026-12-12T10:00:00.000Z',
  periodDays: 30,
  nearExpiryDays: 30,
  expiringSoonDays: 3,
  health: {
    generatedAt: '2026-12-12T10:00:00.000Z',
    periodDays: 30,
    openIncidentsCount: 0,
    monitoringIncidentsCount: 0,
    resolvedIncidentsCount: 0,
    criticalHighIncidentsCount: 0,
    pendingFollowUpsCount: 0,
    mortalityInPeriod: 0,
    recentIncidents: [],
    recentObservations: [],
    upcomingFollowUps: [],
  },
  vaccinations: {
    generatedAt: '2026-12-12T10:00:00.000Z',
    upcomingCount: 0,
    overdueCount: 0,
    postponedCount: 0,
    completedRecentCount: 0,
    upcomingSchedules: [],
    overdueSchedules: [],
    postponedSchedules: [],
    recentRecords: [],
  },
  medications: {
    generatedAt: '2026-12-12T10:00:00.000Z',
    nearExpiryDays: 30,
    activeMedicationsCount: 0,
    availableBatchesCount: 0,
    lowStockMedicationsCount: 0,
    expiredBatchesCount: 0,
    nearExpiryBatchesCount: 0,
    lowStockAlerts: [],
    expiryAlerts: [],
    recentMovements: [],
  },
  treatments: {
    generatedAt: '2026-12-12T10:00:00.000Z',
    periodDays: 30,
    plannedCount: 0,
    activeCount: 0,
    completedCount: 0,
    discontinuedCount: 0,
    overdueCount: 0,
    administrationsInPeriodCount: 0,
    upcomingTreatments: [],
    overdueTreatments: [],
    recentAdministrations: [],
  },
  withdrawals: {
    generatedAt: '2026-12-12T10:00:00.000Z',
    referenceDate: '2026-12-12',
    expiringSoonDays: 3,
    activeEggCount: 0,
    activeMeatCount: 0,
    expiringSoonCount: 0,
    expiredStillActiveCount: 0,
    clearedRecentCount: 0,
    supersededRecentCount: 0,
    activeEggRestrictions: [],
    activeMeatRestrictions: [],
    expiringSoonRestrictions: [],
    expiredStillActiveRestrictions: [],
  },
};

const sampleHealthOperations: HealthOperationsDashboardSummary = {
  ...emptyHealthOperations,
  health: {
    ...emptyHealthOperations.health,
    openIncidentsCount: 2,
    criticalHighIncidentsCount: 1,
    pendingFollowUpsCount: 1,
    mortalityInPeriod: 20,
    recentIncidents: [
      {
        id: 1,
        reference: 'INC-20261212-A1',
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        houseId: 1,
        houseCode: 'LAY-01',
        houseName: 'North Layer 1',
        incidentDate: '2026-12-12',
        title: 'Mild sneezing',
        observedSymptoms: 'Sneezing',
        suspectedCondition: null,
        confirmedDiagnosis: null,
        severity: 'HIGH',
        status: 'OPEN',
        affectedCount: 12,
        followUpDate: '2026-12-14',
        followUpStatus: 'SCHEDULED',
        resolutionNotes: null,
        resolvedAt: null,
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-12T08:00:00.000Z',
        updatedAt: '2026-12-12T08:00:00.000Z',
      },
    ],
  },
  vaccinations: {
    ...emptyHealthOperations.vaccinations,
    upcomingCount: 1,
    overdueCount: 1,
    overdueSchedules: [
      {
        id: 5,
        scheduleName: 'NDV Booster',
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        vaccineId: 1,
        vaccineCode: 'VAC-NDV',
        vaccineName: 'Newcastle Lasota',
        scheduledDate: '2026-12-10',
        effectiveDate: '2026-12-10',
        isOverdue: true,
        recommendedAgeDays: 21,
        recommendedStage: null,
        veterinaryGuidanceSource: 'Vet schedule',
        vetInstructions: null,
        assignedToId: null,
        assignedToName: null,
        status: 'SCHEDULED',
        postponedToDate: null,
        statusReason: null,
        notes: null,
        createdAt: '2026-12-01T08:00:00.000Z',
      },
    ],
  },
  medications: {
    ...emptyHealthOperations.medications,
    activeMedicationsCount: 2,
    lowStockMedicationsCount: 1,
    nearExpiryBatchesCount: 1,
    expiredBatchesCount: 1,
    lowStockAlerts: [
      {
        medicationId: 1,
        code: 'MED-OXY',
        name: 'Oxytet 20%',
        baseUnit: 'ML',
        usableStockUnits: 150,
        lowStockThresholdUnits: 500,
      },
    ],
    expiryAlerts: [
      {
        batchId: 2,
        medicationId: 1,
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        batchNumber: 'B-EXP-01',
        expiryDate: '2026-12-01',
        currentQuantityUnits: 100,
        baseUnit: 'ML',
        status: 'EXPIRED',
      },
    ],
  },
  treatments: {
    ...emptyHealthOperations.treatments,
    plannedCount: 1,
    activeCount: 1,
    completedCount: 2,
    discontinuedCount: 1,
    overdueCount: 1,
    administrationsInPeriodCount: 3,
    overdueTreatments: [
      {
        id: 7,
        reference: 'TRT-2026-007',
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        houseId: 1,
        houseCode: 'LAY-01',
        houseName: 'North Layer 1',
        incidentId: 1,
        incidentReference: 'INC-20261212-A1',
        incidentTitle: 'Mild sneezing',
        consultationId: null,
        consultationVetName: null,
        medicationId: 1,
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        medicationBaseUnit: 'ML',
        reason: 'Respiratory course',
        vetInstructionSource: 'Vet prescription',
        prescribingVet: 'Dr. Wanjiku',
        startDate: '2026-12-05',
        endDate: '2026-12-10',
        dosageInstructions: '100 ml daily',
        administrationMethod: 'Drinking water',
        frequency: 'Daily',
        responsibleUserId: 3,
        responsibleUserName: 'Manager',
        status: 'ACTIVE',
        statusReason: null,
        notes: null,
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-05T08:00:00.000Z',
        updatedAt: '2026-12-05T08:00:00.000Z',
      },
    ],
    recentAdministrations: [
      {
        id: 21,
        treatmentId: 7,
        treatmentReference: 'TRT-2026-007',
        flockId: 10,
        flockReference: 'FLK-2026-01',
        houseCode: 'LAY-01',
        eventType: 'ADMINISTERED',
        eventDate: '2026-12-12',
        birdsAdministered: 900,
        administrationMethod: 'Drinking water',
        quantityIssuedUnits: 100,
        displayQuantity: '100',
        displayUnit: 'ML',
        batchId: 3,
        batchNumber: 'B-ACT-02',
        batchExpiryDate: '2027-06-01',
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        medicationBaseUnit: 'ML',
        stockMovementId: 55,
        idempotencyKey: 'adm-21',
        detail: 'Dose administered',
        notes: null,
        administeredById: 3,
        administeredByName: 'Manager',
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-12T09:00:00.000Z',
      },
    ],
  },
  withdrawals: {
    ...emptyHealthOperations.withdrawals,
    activeEggCount: 1,
    activeMeatCount: 1,
    expiringSoonCount: 1,
    expiredStillActiveCount: 1,
    clearedRecentCount: 2,
    supersededRecentCount: 1,
    activeEggRestrictions: [
      {
        id: 90,
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        treatmentId: 7,
        treatmentReference: 'TRT-2026-007',
        administrationId: 21,
        administrationDate: '2026-12-12',
        medicationId: 1,
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        restrictionType: 'EGG',
        withdrawalDays: 2,
        restrictionEndDate: '2026-12-14',
        nextEligibleDate: '2026-12-15',
        instructionSource: 'Vet prescription',
        prescribingVet: 'Dr. Wanjiku',
        startDate: '2026-12-12',
        lastAdministrationDate: '2026-12-12',
        eggWithdrawalDays: 2,
        meatWithdrawalDays: 0,
        eggRestrictionEndDate: '2026-12-14',
        meatRestrictionEndDate: null,
        vetInstructions: null,
        responsibleUserId: 3,
        responsibleUserName: 'Manager',
        status: 'ACTIVE',
        supersedesRestrictionId: null,
        amendmentReason: null,
        clearedAt: null,
        clearedById: null,
        clearedByName: null,
        clearanceReason: null,
        clearanceEvidenceSource: null,
        notes: null,
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-12T09:10:00.000Z',
        updatedAt: '2026-12-12T09:10:00.000Z',
      },
    ],
    activeMeatRestrictions: [
      {
        id: 91,
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        treatmentId: 7,
        treatmentReference: 'TRT-2026-007',
        administrationId: 21,
        administrationDate: '2026-12-12',
        medicationId: 1,
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        restrictionType: 'MEAT',
        withdrawalDays: 10,
        restrictionEndDate: '2026-12-22',
        nextEligibleDate: '2026-12-23',
        instructionSource: 'Vet prescription',
        prescribingVet: 'Dr. Wanjiku',
        startDate: '2026-12-12',
        lastAdministrationDate: '2026-12-12',
        eggWithdrawalDays: 0,
        meatWithdrawalDays: 10,
        eggRestrictionEndDate: null,
        meatRestrictionEndDate: '2026-12-22',
        vetInstructions: null,
        responsibleUserId: 3,
        responsibleUserName: 'Manager',
        status: 'ACTIVE',
        supersedesRestrictionId: null,
        amendmentReason: null,
        clearedAt: null,
        clearedById: null,
        clearedByName: null,
        clearanceReason: null,
        clearanceEvidenceSource: null,
        notes: null,
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-12T09:10:00.000Z',
        updatedAt: '2026-12-12T09:10:00.000Z',
      },
    ],
    expiringSoonRestrictions: [],
    expiredStillActiveRestrictions: [
      {
        id: 89,
        flockId: 10,
        flockReference: 'FLK-2026-01',
        flockName: 'Isa Brown Batch A',
        treatmentId: 7,
        treatmentReference: 'TRT-2026-007',
        administrationId: null,
        administrationDate: null,
        medicationId: 1,
        medicationCode: 'MED-OXY',
        medicationName: 'Oxytet 20%',
        restrictionType: 'EGG',
        withdrawalDays: 3,
        restrictionEndDate: '2026-12-10',
        nextEligibleDate: '2026-12-11',
        instructionSource: 'Vet prescription',
        prescribingVet: 'Dr. Wanjiku',
        startDate: '2026-12-07',
        lastAdministrationDate: '2026-12-07',
        eggWithdrawalDays: 3,
        meatWithdrawalDays: 0,
        eggRestrictionEndDate: '2026-12-10',
        meatRestrictionEndDate: null,
        vetInstructions: null,
        responsibleUserId: 3,
        responsibleUserName: 'Manager',
        status: 'ACTIVE',
        supersedesRestrictionId: null,
        amendmentReason: null,
        clearedAt: null,
        clearedById: null,
        clearedByName: null,
        clearanceReason: null,
        clearanceEvidenceSource: null,
        notes: null,
        recordedById: 3,
        recordedByName: 'Manager',
        createdAt: '2026-12-07T09:10:00.000Z',
        updatedAt: '2026-12-07T09:10:00.000Z',
      },
    ],
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(dashboardService, 'healthOperations').mockResolvedValue(sampleHealthOperations);
  vi.spyOn(eggsService, 'summary').mockResolvedValue({
    generatedAt: '2026-12-12T10:00:00.000Z',
    periodDays: 14,
    today: { date: '2026-12-12', totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5, collectionsCount: 1 },
    weekly: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 },
    monthly: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 },
    period: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5, collectionsCount: 1, averageDailyEggs: 32, layingRatePct: 90 },
    byHouse: [],
    byFlock: [],
    trend: [{ date: '2026-12-12', totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 }],
    recentCollections: [],
  });
  vi.spyOn(feedService, 'summary').mockResolvedValue({
    generatedAt: '2026-12-12T10:00:00.000Z',
    periodDays: 14,
    totalStockGrams: 120000,
    activeFeedTypes: 1,
    lowStockAlerts: [],
    todayConsumedGrams: 25000,
    weeklyConsumedGrams: 25000,
    monthlyConsumedGrams: 25000,
    periodConsumedGrams: 25000,
    byFeedType: [],
    byFlock: [],
    byHouse: [],
    trend: [],
    recentMovements: [],
  });
});

describe('TodayPage', () => {
  it('renders live admin dashboard stats, live farm KPIs, and awaiting-module slots for ADMIN', async () => {
    useAuthMock.mockReturnValue({ user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(dashboardService, 'admin').mockResolvedValue({
      generatedAt: '2026-12-12T10:00:00.000Z',
      systemHealth: { status: 'ok', database: 'connected' },
      users: {
        total: 7,
        active: 5,
        pendingCustomers: 2,
        disabled: 0,
        lockedOut: 0,
        byRole: { ADMIN: 1, MANAGER: 1, WORKER: 2, DISPATCHER: 1, DRIVER: 0, CUSTOMER: 2 },
      },
      pendingCustomers: [
        { id: 10, fullName: 'Pending Buyer', email: 'buyer@test.co', phone: '+254700111222', address: null, createdAt: '2026-12-12T08:00:00.000Z' },
      ],
      recentActivity: [],
      unreadNotifications: 2,
      pendingModules: { houses: null, flocks: null, eggs: null, feed: null, health: null, finance: null, orders: null, deliveries: null },
    });
    vi.spyOn(dashboardService, 'farmOverview').mockResolvedValue(sampleFarmOverview);
    vi.spyOn(auditService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });

    renderPage();
    expect(await screen.findByText('Farm KPIs')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin dashboard' })).toBeInTheDocument();
    expect(screen.queryByText('Awaiting Orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Awaiting Finance')).not.toBeInTheDocument();
    expect(screen.queryByText(/API ok/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Live from /i)).not.toBeInTheDocument();
    expect(screen.queryByText('Total users')).not.toBeInTheDocument();
    expect(screen.queryByText('Unread notifications')).not.toBeInTheDocument();
    expect(screen.queryByText('Disabled accounts')).not.toBeInTheDocument();
    expect(screen.queryByText('Locked accounts')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Pending approvals/i })).toHaveAttribute('href', '#pending-approvals');
    expect(screen.getByText('Available capacity')).toBeInTheDocument();
    expect(screen.getAllByText('Active birds')).toHaveLength(1);
    expect(screen.getAllByText('900').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('450').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('House LAY-01 approaching capacity')).toBeInTheDocument();
    expect(screen.getAllByText('Pending Buyer')).toHaveLength(2);
    expect(screen.getByText('Vaccinations, medications, treatments & withdrawals')).toBeInTheDocument();
    expect(screen.getByText('Treatment plans (lifecycle)')).toBeInTheDocument();
    expect(screen.getByText('Actual medication administrations')).toBeInTheDocument();
    expect(screen.getByText('Withdrawal compliance (Egg & Meat)')).toBeInTheDocument();
    expect(screen.queryByText(/Demonstration data\./)).not.toBeInTheDocument();
  });

  it('shows locked/disabled account warnings and API health warning on ADMIN Today page when non-zero or unhealthy', async () => {
    useAuthMock.mockReturnValue({ user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(dashboardService, 'admin').mockResolvedValue({
      generatedAt: '2026-12-12T10:00:00.000Z',
      systemHealth: { status: 'degraded', database: 'disconnected' } as unknown as { status: 'ok'; database: 'connected' },
      users: {
        total: 5,
        active: 3,
        pendingCustomers: 0,
        disabled: 1,
        lockedOut: 2,
        byRole: { ADMIN: 1, MANAGER: 1, WORKER: 2, DISPATCHER: 0, DRIVER: 0, CUSTOMER: 1 },
      },
      pendingCustomers: [],
      recentActivity: [],
      unreadNotifications: 0,
      pendingModules: { houses: null, flocks: null, eggs: null, feed: null, health: null, finance: null, orders: null, deliveries: null },
    });
    vi.spyOn(dashboardService, 'farmOverview').mockResolvedValue(sampleFarmOverview);
    vi.spyOn(auditService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });

    renderPage();
    expect(await screen.findByText('Locked accounts')).toBeInTheDocument();
    expect(screen.getByText('Disabled accounts')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/system health check failed/i);
  });

  it('renders live operational overview with period selector and all five health-operation summaries for MANAGER', async () => {
    useAuthMock.mockReturnValue({ user: { id: 3, role: 'MANAGER', fullName: 'Manager', email: 'm@b.co', phone: null, status: 'ACTIVE' } });
    const spy = vi.spyOn(dashboardService, 'farmOverview').mockResolvedValue(sampleFarmOverview);

    renderPage();
    expect(await screen.findByRole('link', { name: 'Manage houses' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage flocks' })).toBeInTheDocument();
    expect(screen.getByText(/INC-20261212-A1/)).toBeInTheDocument();
    expect(screen.getByText(/Low stock: MED-OXY/)).toBeInTheDocument();
    expect(screen.getByText(/Expired: MED-OXY batch B-EXP-01/)).toBeInTheDocument();
    expect(screen.getByText(/synced manually in Health/i)).toBeInTheDocument();
    expect(screen.getByText(/Verified stock-deducted doses \(separate from treatment plans\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/Egg withdrawal: FLK-2026-01/)).toHaveLength(2);
    expect(screen.getByText(/Meat withdrawal: FLK-2026-01/)).toBeInTheDocument();
    expect(screen.getByText(/Expired restrictions still marked ACTIVE/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Period'), '7');
    await waitFor(() => expect(spy).toHaveBeenCalledWith(7));
  });

  it('renders live read-only operational overview for WORKER without demonstration data or admin actions', async () => {
    useAuthMock.mockReturnValue({ user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(dashboardService, 'farmOverview').mockResolvedValue(sampleFarmOverview);

    renderPage();
    expect(await screen.findByRole('link', { name: 'View houses' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View flocks' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View vaccinations' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View treatments' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View withdrawals' })).toBeInTheDocument();
    expect(screen.getByText('Read-only vaccination schedule overview.')).toBeInTheDocument();
    expect(screen.queryByText(/Demonstration data\./)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Admin dashboard' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('shows error and retry instead of silent zeros when health-operations fails, and renders clean empty states when empty', async () => {
    useAuthMock.mockReturnValue({ user: { id: 3, role: 'MANAGER', fullName: 'Manager', email: 'm@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(dashboardService, 'farmOverview').mockResolvedValue(sampleFarmOverview);
    const healthSpy = vi
      .spyOn(dashboardService, 'healthOperations')
      .mockRejectedValueOnce(new Error('Health operations unavailable'))
      .mockResolvedValueOnce(emptyHealthOperations);

    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load farm overview.');
    expect(screen.queryByText('Withdrawal compliance (Egg & Meat)')).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No active or pending-review withdrawal restrictions')).toBeInTheDocument();
    expect(healthSpy).toHaveBeenCalledTimes(2);
  });
});
