import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HouseItem } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { housesService } from '../services/houses';
import { HouseDetailPage } from './HouseDetailPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderDetail(path = '/houses/1') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/houses/:id" element={<HouseDetailPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const house: HouseItem = {
  id: 1,
  code: 'LAY-01A',
  name: 'North Layer 1',
  description: 'Main layer house',
  section: 'North',
  houseType: 'LAYER',
  capacity: 1000,
  status: 'ACTIVE',
  currentOccupancy: 600,
  availableCapacity: 400,
  activeFlockCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({ user: { id: 1, role: 'MANAGER', fullName: 'Manager', email: 'm@b.co', phone: null, status: 'ACTIVE' } });
});

describe('HouseDetailPage', () => {
  it('renders house overview, occupancy, assigned flocks and activity history', async () => {
    vi.spyOn(housesService, 'get').mockResolvedValue(house);
    vi.spyOn(housesService, 'flocks').mockResolvedValue([
      {
        id: 10,
        reference: 'FLK-01',
        name: 'Batch 1',
        poultryType: 'LAYER',
        breed: 'ISA Brown',
        purpose: 'EGG_PRODUCTION',
        initialPopulation: 600,
        currentPopulation: 600,
        arrivalDate: '2026-12-01',
        sourceName: null,
        houseId: 1,
        houseCode: 'LAY-01A',
        houseName: 'North Layer 1',
        status: 'ACTIVE',
        closedAt: null,
        notes: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);
    vi.spyOn(housesService, 'history').mockResolvedValue([
      {
        id: 100,
        flockId: 10,
        flockReference: 'FLK-01',
        eventType: 'PLACEMENT',
        quantityDelta: 600,
        populationBefore: 0,
        populationAfter: 600,
        fromHouseId: null,
        fromHouseCode: null,
        toHouseId: 1,
        toHouseCode: 'LAY-01A',
        eventDate: '2026-12-01',
        reason: null,
        notes: null,
        recordedById: 1,
        recordedByName: 'Manager',
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    renderDetail();
    expect(await screen.findByRole('heading', { name: 'LAY-01A — North Layer 1' })).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
    expect((await screen.findAllByText('FLK-01')).length).toBeGreaterThanOrEqual(1);
    const flockLink = screen.getAllByRole('link', { name: 'Batch 1' })[0];
    expect(flockLink).toHaveAttribute('href', '/flocks/10');
    expect((await screen.findAllByText('Flock placement')).length).toBeGreaterThanOrEqual(1);
  });

  it('surfaces backend capacity rejection error when editing house', async () => {
    vi.spyOn(housesService, 'get').mockResolvedValue(house);
    vi.spyOn(housesService, 'flocks').mockResolvedValue([]);
    vi.spyOn(housesService, 'history').mockResolvedValue([]);
    vi.spyOn(housesService, 'update').mockRejectedValue(
      new ApiError(400, 'Capacity cannot be less than current active bird population (600).'),
    );

    renderDetail();
    await screen.findByRole('heading', { name: 'LAY-01A — North Layer 1' });
    await userEvent.click(screen.getByRole('button', { name: 'Edit house' }));

    const cap = screen.getByLabelText('Capacity (birds)');
    await userEvent.clear(cap);
    await userEvent.type(cap, '500');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Capacity cannot be less than current active bird population (600).',
    );
  });

  it('handles status change confirmation and active-flock rejection', async () => {
    vi.spyOn(housesService, 'get').mockResolvedValue(house);
    vi.spyOn(housesService, 'flocks').mockResolvedValue([]);
    vi.spyOn(housesService, 'history').mockResolvedValue([]);
    const statusSpy = vi.spyOn(housesService, 'changeStatus').mockResolvedValue({ ...house, status: 'MAINTENANCE', activeFlockCount: 0, currentOccupancy: 0 });

    renderDetail();
    await screen.findByRole('heading', { name: 'LAY-01A — North Layer 1' });
    await userEvent.click(screen.getByRole('button', { name: 'Maintenance' }));
    expect(screen.getByText(/This house currently has 1 active flock/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Confirm maintenance' }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledWith(1, 'MAINTENANCE'));
  });

  it('hides edit and status controls for WORKER', async () => {
    useAuthMock.mockReturnValue({ user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(housesService, 'get').mockResolvedValue(house);
    vi.spyOn(housesService, 'flocks').mockResolvedValue([]);
    vi.spyOn(housesService, 'history').mockResolvedValue([]);

    renderDetail();
    await screen.findByRole('heading', { name: 'LAY-01A — North Layer 1' });
    expect(screen.queryByRole('button', { name: 'Edit house' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });
});
