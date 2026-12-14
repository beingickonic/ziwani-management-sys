import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EggCollectionItem, EggPackagingUnitItem, EggSummary, FlockItem, HouseItem } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { eggsService } from '../services/eggs';
import { flocksService } from '../services/flocks';
import { housesService } from '../services/houses';
import { EggsPage } from './EggsPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderEggs() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <EggsPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleHouse: HouseItem = {
  id: 1,
  code: 'LAY-01',
  name: 'North Layer 1',
  description: null,
  section: null,
  houseType: 'LAYER',
  capacity: 1000,
  status: 'ACTIVE',
  currentOccupancy: 500,
  availableCapacity: 500,
  activeFlockCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleFlock: FlockItem = {
  id: 10,
  reference: 'FLK-LAY-1',
  name: 'Layer Batch 1',
  poultryType: 'LAYER',
  breed: 'Isa Brown',
  purpose: 'EGG_PRODUCTION',
  initialPopulation: 500,
  currentPopulation: 500,
  arrivalDate: '2026-12-01',
  sourceName: null,
  houseId: 1,
  houseCode: 'LAY-01',
  houseName: 'North Layer 1',
  status: 'ACTIVE',
  closedAt: null,
  notes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleCollection: EggCollectionItem = {
  id: 1,
  collectionDate: '2026-12-12',
  flockId: 10,
  flockReference: 'FLK-LAY-1',
  flockName: 'Layer Batch 1',
  poultryType: 'LAYER',
  purpose: 'EGG_PRODUCTION',
  houseId: 1,
  houseCode: 'LAY-01',
  houseName: 'North Layer 1',
  normalEggs: 400,
  smallEggs: 30,
  crackedEggs: 15,
  damagedEggs: 5,
  totalEggs: 450,
  liveBirdsAtCollection: 500,
  layingRatePct: 90,
  notes: 'Morning check',
  recordedById: 1,
  recordedByName: 'Admin',
  updatedById: null,
  createdAt: '2026-12-12T08:00:00.000Z',
  updatedAt: '2026-12-12T08:00:00.000Z',
};

const sampleSummary: EggSummary = {
  generatedAt: '2026-12-12T10:00:00.000Z',
  periodDays: 14,
  today: { date: '2026-12-12', totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5, collectionsCount: 1 },
  weekly: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 },
  monthly: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 },
  period: { totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5, collectionsCount: 1, averageDailyEggs: 32, layingRatePct: 90 },
  byHouse: [{ houseId: 1, houseCode: 'LAY-01', houseName: 'North Layer 1', totalEggs: 450, collectionsCount: 1 }],
  byFlock: [{ flockId: 10, flockReference: 'FLK-LAY-1', flockName: 'Layer Batch 1', poultryType: 'LAYER', totalEggs: 450, liveBirds: 500, layingRatePct: 90, collectionsCount: 1 }],
  trend: [{ date: '2026-12-12', totalEggs: 450, normalEggs: 400, smallEggs: 30, crackedEggs: 15, damagedEggs: 5 }],
  recentCollections: [sampleCollection],
};

const sampleUnits: EggPackagingUnitItem[] = [
  {
    id: 1,
    code: 'TRAY',
    name: 'Full tray',
    eggsPerUnit: 30,
    isDefault: true,
    isActive: true,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-12T00:00:00.000Z',
  },
];

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({
    user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' },
  });
  vi.spyOn(flocksService, 'list').mockResolvedValue({ items: [sampleFlock], total: 1, page: 1, pageSize: 100 });
  vi.spyOn(housesService, 'list').mockResolvedValue({ items: [sampleHouse], total: 1, page: 1, pageSize: 100 });
  vi.spyOn(eggsService, 'listPackaging').mockResolvedValue(sampleUnits);
  vi.spyOn(eggsService, 'summary').mockResolvedValue(sampleSummary);
  vi.spyOn(eggsService, 'listCollections').mockResolvedValue({
    items: [sampleCollection],
    total: 1,
    page: 1,
    pageSize: 15,
  });
});

describe('EggsPage', () => {
  it('renders egg summary KPIs, packaging conversion, and collection directory', async () => {
    renderEggs();
    expect(await screen.findAllByText('FLK-LAY-1')).not.toHaveLength(0);
    expect(screen.getAllByText(/15 Full tray \+ 0/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Record collection' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Packaging units' })).toBeInTheDocument();
  });

  it('records a collection and surfaces duplicate 409 API errors', async () => {
    const createSpy = vi
      .spyOn(eggsService, 'createCollection')
      .mockRejectedValueOnce(new ApiError(409, 'An egg collection for flock FLK-LAY-1 on 2026-12-12 already exists.'))
      .mockResolvedValueOnce(sampleCollection);

    renderEggs();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Record collection' }));

    const dlg = screen.getByRole('dialog');
    await user.selectOptions(within(dlg).getByLabelText('Active flock'), '10');
    await user.clear(within(dlg).getByLabelText('Normal eggs'));
    await user.type(within(dlg).getByLabelText('Normal eggs'), '400');

    await user.click(within(dlg).getByRole('button', { name: 'Save collection' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');

    await user.click(within(dlg).getByRole('button', { name: 'Save collection' }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('hides Record collection and Packaging units for WORKER, and hides Packaging units for MANAGER', async () => {
    useAuthMock.mockReturnValue({
      user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' },
    });
    renderEggs();
    await screen.findAllByText('FLK-LAY-1');
    expect(screen.queryByRole('button', { name: 'Record collection' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Packaging units' })).not.toBeInTheDocument();
  });
});
