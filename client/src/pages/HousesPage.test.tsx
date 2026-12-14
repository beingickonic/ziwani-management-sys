import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HouseItem } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { housesService } from '../services/houses';
import { HousesPage } from './HousesPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderHouses() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <HousesPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleHouse: HouseItem = {
  id: 1,
  code: 'LAY-01A',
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

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({ user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' } });
});

describe('HousesPage', () => {
  it('renders loading state then directory rows and summary counts', async () => {
    vi.spyOn(housesService, 'list').mockImplementation(async (q) => {
      if (q?.status === 'MAINTENANCE' || q?.status === 'INACTIVE') {
        return { items: [], total: 0, page: 1, pageSize: 1 };
      }
      return { items: [sampleHouse], total: 1, page: 1, pageSize: 15 };
    });

    renderHouses();
    expect(screen.getByRole('status', { name: 'Loading houses' })).toBeInTheDocument();
    expect((await screen.findAllByText('LAY-01A')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Partially occupied').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Add house' })).toBeInTheDocument();
  });

  it('renders empty state when no houses exist', async () => {
    vi.spyOn(housesService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 15 });
    renderHouses();
    expect(await screen.findByText('No houses recorded')).toBeInTheDocument();
  });

  it('renders error state when API fails', async () => {
    vi.spyOn(housesService, 'list').mockRejectedValue(new Error('Network down'));
    renderHouses();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load houses.');
  });

  it('supports search, status filtering, and pagination', async () => {
    const listSpy = vi.spyOn(housesService, 'list').mockResolvedValue({
      items: Array.from({ length: 15 }, (_, i) => ({ ...sampleHouse, id: i + 1, code: `H-${i + 1}` })),
      total: 20,
      page: 1,
      pageSize: 15,
    });

    renderHouses();
    await screen.findByText('Page 1 of 2 (20 houses)');

    await userEvent.type(screen.getByLabelText('Search houses'), 'North');
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ search: 'North', page: 1 })));

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'MAINTENANCE');
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ status: 'MAINTENANCE', page: 1 })));

    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ page: 2 })));
  });

  it('validates and creates a house via CreateHouseModal', async () => {
    vi.spyOn(housesService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 15 });
    const createSpy = vi.spyOn(housesService, 'create').mockResolvedValue(sampleHouse);

    renderHouses();
    await screen.findByText('No houses recorded');

    await userEvent.click(screen.getAllByRole('button', { name: 'Add house' })[0]!);
    const dlg = screen.getByRole('dialog', { name: 'Register poultry house' });
    expect(dlg).toBeInTheDocument();

    // Validation errors on empty submit
    await userEvent.click(screen.getByRole('button', { name: 'Register house' }));
    expect(await screen.findByText('House code must be at least 2 characters')).toBeInTheDocument();
    expect(createSpy).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('House code'), 'LAY-01A');
    await userEvent.type(screen.getByLabelText('House name'), 'North Layer 1');
    await userEvent.type(screen.getByLabelText('Capacity (birds)'), '1000');
    await userEvent.click(screen.getByRole('button', { name: 'Register house' }));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'LAY-01A', name: 'North Layer 1', capacity: 1000 }),
        expect.anything(),
      ),
    );
    expect(await screen.findByText('House LAY-01A registered')).toBeInTheDocument();
  });

  it('hides Add house button for WORKER', async () => {
    useAuthMock.mockReturnValue({ user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(housesService, 'list').mockResolvedValue({ items: [sampleHouse], total: 1, page: 1, pageSize: 15 });
    renderHouses();
    await screen.findAllByText('LAY-01A');
    expect(screen.queryByRole('button', { name: 'Add house' })).not.toBeInTheDocument();
  });
});
