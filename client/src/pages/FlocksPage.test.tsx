import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlockItem, HouseItem } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flocksService } from '../services/flocks';
import { housesService } from '../services/houses';
import { FlocksPage } from './FlocksPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderFlocks() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <FlocksPage />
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

const sampleFlock: FlockItem = {
  id: 10,
  reference: 'FLK-2026-01',
  name: 'Isa Brown Batch A',
  poultryType: 'LAYER',
  breed: 'Isa Brown',
  purpose: 'EGG_PRODUCTION',
  initialPopulation: 600,
  currentPopulation: 600,
  arrivalDate: '2026-12-01',
  sourceName: 'Kenchic Hatchery',
  houseId: 1,
  houseCode: 'LAY-01',
  houseName: 'North Layer 1',
  status: 'ACTIVE',
  closedAt: null,
  notes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({
    user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' },
  });
  vi.spyOn(housesService, 'list').mockResolvedValue({
    items: [sampleHouse],
    total: 1,
    page: 1,
    pageSize: 100,
  });
});

describe('FlocksPage', () => {
  it('renders loading state then directory rows and summary counts', async () => {
    vi.spyOn(flocksService, 'list').mockImplementation(async (q) => {
      if (q?.pageSize === 1) return { items: [sampleFlock], total: 1, page: 1, pageSize: 1 };
      return { items: [sampleFlock], total: 1, page: 1, pageSize: 15 };
    });

    renderFlocks();
    expect(screen.getByRole('status', { name: 'Loading flocks' })).toBeInTheDocument();
    expect((await screen.findAllByText('FLK-2026-01')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Isa Brown Batch A').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Birds placed to date')).toBeInTheDocument();
    expect(screen.queryByText('Total flocks')).not.toBeInTheDocument();
    expect(screen.getAllByText('01/12/2026').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Add flock')).toBeInTheDocument();
  });

  it('shows Not recorded when breed is empty', async () => {
    vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [{ ...sampleFlock, breed: null }],
      total: 1,
      page: 1,
      pageSize: 15,
    });
    renderFlocks();
    expect((await screen.findAllByText('FLK-2026-01')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
    expect(screen.queryByText('-')).not.toBeInTheDocument();
  });

  it('supports search, filtering, and pagination', async () => {
    const spy = vi.spyOn(flocksService, 'list').mockResolvedValue({
      items: [sampleFlock],
      total: 20,
      page: 1,
      pageSize: 15,
    });

    renderFlocks();
    await screen.findAllByText('FLK-2026-01');

    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Search flocks'), 'Isa');
    await user.selectOptions(screen.getByLabelText('Poultry type'), 'LAYER');
    await user.selectOptions(screen.getByLabelText('Status'), 'ACTIVE');
    await user.selectOptions(screen.getByLabelText('Purpose'), 'EGG_PRODUCTION');
    await user.selectOptions(screen.getByLabelText('House'), '1');

    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'Isa',
          poultryType: 'LAYER',
          status: 'ACTIVE',
          purpose: 'EGG_PRODUCTION',
          houseId: 1,
          page: 1,
        }),
      ),
    );

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.objectContaining({ page: 2 })));
  });

  it('validates and creates a flock, surfacing duplicate reference API errors', async () => {
    vi.spyOn(flocksService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 15 });
    const createSpy = vi
      .spyOn(flocksService, 'create')
      .mockRejectedValueOnce(new ApiError(409, 'A flock with reference FLK-2026-01 already exists.'))
      .mockResolvedValueOnce(sampleFlock);

    renderFlocks();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Add flock' }));

    // Empty submission shows validation errors
    await user.click(screen.getByRole('button', { name: 'Register flock' }));
    expect(await screen.findByText('Flock reference must be at least 2 characters')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Flock reference'), 'FLK-2026-01');
    await user.type(screen.getByLabelText('Flock name'), 'Isa Brown Batch A');
    await user.type(screen.getByLabelText('Initial population (birds)'), '300');
    await user.selectOptions(screen.getByLabelText('Assigned active house'), '1');

    // First submit triggers 409 error
    await user.click(screen.getByRole('button', { name: 'Register flock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('A flock with reference FLK-2026-01 already exists.');

    // Second submit succeeds
    await user.click(screen.getByRole('button', { name: 'Register flock' }));
    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('renders API error state and hides Add flock for WORKER', async () => {
    useAuthMock.mockReturnValue({
      user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' },
    });
    vi.spyOn(flocksService, 'list').mockRejectedValue(new ApiError(500, 'Server error'));

    renderFlocks();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load flocks.');
    expect(screen.queryByRole('button', { name: 'Add flock' })).not.toBeInTheDocument();
  });
});
