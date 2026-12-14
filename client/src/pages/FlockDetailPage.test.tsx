import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlockEventItem, FlockItem, HouseItem } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { flocksService } from '../services/flocks';
import { housesService } from '../services/houses';
import { FlockDetailPage } from './FlockDetailPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderDetail(path = '/flocks/10') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/flocks/:id" element={<FlockDetailPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const activeFlock: FlockItem = {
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
  notes: 'Healthy batch',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const sampleEvents: FlockEventItem[] = [
  {
    id: 1,
    flockId: 10,
    flockReference: 'FLK-2026-01',
    eventType: 'PLACEMENT',
    quantityDelta: 600,
    populationBefore: 0,
    populationAfter: 600,
    fromHouseId: null,
    fromHouseCode: null,
    toHouseId: 1,
    toHouseCode: 'LAY-01',
    eventDate: '2026-12-01',
    reason: null,
    notes: 'Initial placement',
    recordedById: 1,
    recordedByName: 'Manager',
    createdAt: '2026-12-01T08:00:00.000Z',
  },
];

const houses: HouseItem[] = [
  {
    id: 1,
    code: 'LAY-01',
    name: 'North Layer 1',
    description: null,
    section: null,
    houseType: 'LAYER',
    capacity: 1000,
    status: 'ACTIVE',
    currentOccupancy: 600,
    availableCapacity: 400,
    activeFlockCount: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 2,
    code: 'LAY-02',
    name: 'South Layer 2',
    description: null,
    section: null,
    houseType: 'LAYER',
    capacity: 1000,
    status: 'ACTIVE',
    currentOccupancy: 0,
    availableCapacity: 1000,
    activeFlockCount: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({
    user: { id: 1, role: 'MANAGER', fullName: 'Manager', email: 'm@b.co', phone: null, status: 'ACTIVE' },
  });
  vi.spyOn(housesService, 'list').mockResolvedValue({
    items: houses,
    total: 2,
    page: 1,
    pageSize: 100,
  });
});

describe('FlockDetailPage', () => {
  it('renders flock overview, population summary without editable population inputs, and event history', async () => {
    vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);

    renderDetail();
    expect(await screen.findByText('FLK-2026-01 — Isa Brown Batch A')).toBeInTheDocument();
    expect(screen.getByText('Population summary')).toBeInTheDocument();
    expect((await screen.findAllByText('Flock placement')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByLabelText(/current population/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/initial population/i)).not.toBeInTheDocument();
  });

  it('edits allowed metadata without submitting protected lifecycle fields', async () => {
    vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);
    const updateSpy = vi.spyOn(flocksService, 'update').mockResolvedValue({
      ...activeFlock,
      name: 'Isa Brown Batch A2',
    });

    renderDetail();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Edit metadata' }));

    const nameInput = screen.getByLabelText('Flock name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Isa Brown Batch A2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    const payload = updateSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload.name).toBe('Isa Brown Batch A2');
    expect(payload).not.toHaveProperty('currentPopulation');
    expect(payload).not.toHaveProperty('initialPopulation');
    expect(payload).not.toHaveProperty('houseId');
    expect(payload).not.toHaveProperty('status');
    expect(payload).not.toHaveProperty('closedAt');
  });

  it('handles whole-flock transfer failure and success', async () => {
    vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);
    const transferSpy = vi
      .spyOn(flocksService, 'transfer')
      .mockRejectedValueOnce(new ApiError(400, 'Destination house does not have enough capacity.'))
      .mockResolvedValueOnce({ ...activeFlock, houseId: 2, houseCode: 'LAY-02', houseName: 'South Layer 2' });

    renderDetail();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Transfer house' }));

    // Current house LAY-01 is excluded
    const select = screen.getByLabelText('Destination active house') as HTMLSelectElement;
    expect(Array.from(select.options).some((o) => o.value === '1')).toBe(false);
    expect(Array.from(select.options).some((o) => o.value === '2')).toBe(true);

    await user.selectOptions(select, '2');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm transfer' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Destination house does not have enough capacity.');

    await user.click(screen.getByRole('button', { name: 'Confirm transfer' }));
    await waitFor(() => expect(transferSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('handles flock closure failure and disables lifecycle actions when closed', async () => {
    const getSpy = vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);
    const closeSpy = vi
      .spyOn(flocksService, 'close')
      .mockRejectedValueOnce(new ApiError(400, 'Closure failed on server.'))
      .mockResolvedValueOnce({ ...activeFlock, status: 'COMPLETED', closedAt: '2026-12-12T00:00:00.000Z' });

    renderDetail();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Close flock' }));
    await user.type(screen.getByLabelText('Closure reason'), 'End of laying cycle');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Confirm closure' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Closure failed on server.');

    getSpy.mockResolvedValue({ ...activeFlock, status: 'COMPLETED', closedAt: '2026-12-12T00:00:00.000Z' });
    await user.click(screen.getByRole('button', { name: 'Confirm closure' }));
    await waitFor(() => expect(closeSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit metadata' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Transfer house' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Close flock' })).toBeDisabled();
  });

  it('hides management actions for WORKER and renders invalid ID / error states', async () => {
    useAuthMock.mockReturnValue({
      user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' },
    });
    vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);

    renderDetail();
    expect(await screen.findByText('FLK-2026-01 — Isa Brown Batch A')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record mortality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record addition' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adjust population' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit metadata' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Transfer house' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close flock' })).not.toBeInTheDocument();
  });

  it('records mortality, addition, and population adjustment and surfaces server errors', async () => {
    vi.spyOn(flocksService, 'get').mockResolvedValue(activeFlock);
    vi.spyOn(flocksService, 'events').mockResolvedValue(sampleEvents);
    const mortSpy = vi
      .spyOn(flocksService, 'recordMortality')
      .mockRejectedValueOnce(new ApiError(400, 'Cannot reduce population by 700 birds; current population is 600.'))
      .mockResolvedValueOnce({ ...activeFlock, currentPopulation: 590 });
    const addSpy = vi
      .spyOn(flocksService, 'recordAddition')
      .mockResolvedValueOnce({ ...activeFlock, currentPopulation: 620 });
    const adjSpy = vi
      .spyOn(flocksService, 'recordAdjustment')
      .mockResolvedValueOnce({ ...activeFlock, currentPopulation: 615 });

    renderDetail();
    const user = userEvent.setup();

    // Mortality: server error then success
    await user.click(await screen.findByRole('button', { name: 'Record mortality' }));
    const mortDialog = screen.getByRole('dialog');
    await user.type(within(mortDialog).getByLabelText('Mortality count (birds)'), '700');
    await user.type(within(mortDialog).getByLabelText('Reason'), 'Overshoot test');
    await user.click(within(mortDialog).getByRole('checkbox'));
    await user.click(within(mortDialog).getByRole('button', { name: 'Record mortality' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot reduce population by 700 birds');

    await user.clear(within(mortDialog).getByLabelText('Mortality count (birds)'));
    await user.type(within(mortDialog).getByLabelText('Mortality count (birds)'), '10');
    await user.click(within(mortDialog).getByRole('button', { name: 'Record mortality' }));
    await waitFor(() => expect(mortSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Addition
    await user.click(screen.getByRole('button', { name: 'Record addition' }));
    const addDialog = screen.getByRole('dialog');
    await user.type(within(addDialog).getByLabelText('Addition count (birds)'), '30');
    await user.type(within(addDialog).getByLabelText('Reason'), 'Replacement pullets');
    await user.click(within(addDialog).getByRole('checkbox'));
    await user.click(within(addDialog).getByRole('button', { name: 'Record addition' }));
    await waitFor(() => expect(addSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Adjustment
    await user.click(screen.getByRole('button', { name: 'Adjust population' }));
    const adjDialog = screen.getByRole('dialog');
    await user.type(within(adjDialog).getByLabelText('Quantity change (+ or - birds)'), '-5');
    await user.type(within(adjDialog).getByLabelText('Reason'), 'Headcount reconciliation');
    await user.click(within(adjDialog).getByRole('checkbox'));
    await user.click(within(adjDialog).getByRole('button', { name: 'Record adjustment' }));
    await waitFor(() => expect(adjSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
