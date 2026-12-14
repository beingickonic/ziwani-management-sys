import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FeedStockMovementItem, FeedSummary, FeedTypeItem, FlockItem } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { ApiError } from '../lib/api';
import { feedService } from '../services/feed';
import { flocksService } from '../services/flocks';
import { FeedPage } from './FeedPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderFeed() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <FeedPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleFeedType: FeedTypeItem = {
  id: 1,
  code: 'LAY-MASH',
  name: 'Layers Mash',
  description: null,
  poultryCategory: 'LAYER',
  lowStockThresholdGrams: 50000,
  currentStockGrams: 40000,
  isLowStock: true,
  isActive: true,
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
};

const sampleMovement: FeedStockMovementItem = {
  id: 10,
  feedTypeId: 1,
  feedTypeCode: 'LAY-MASH',
  feedTypeName: 'Layers Mash',
  movementType: 'FEED_ISSUED',
  quantityDeltaGrams: -20000,
  balanceBeforeGrams: 60000,
  balanceAfterGrams: 40000,
  movementDate: '2026-12-12',
  flockId: 5,
  flockReference: 'FLK-LAY-1',
  flockName: 'Layer Batch 1',
  houseId: 1,
  houseCode: 'LAY-01',
  houseName: 'North Layer 1',
  referenceNo: null,
  idempotencyKey: 'k-1',
  sourceRef: null,
  reason: null,
  notes: null,
  reversedMovementId: null,
  isReversed: false,
  recordedById: 1,
  recordedByName: 'Manager',
  createdAt: '2026-12-12T08:00:00.000Z',
};

const sampleSummary: FeedSummary = {
  generatedAt: '2026-12-12T10:00:00.000Z',
  periodDays: 14,
  totalStockGrams: 40000,
  activeFeedTypes: 1,
  lowStockAlerts: [
    {
      feedTypeId: 1,
      code: 'LAY-MASH',
      name: 'Layers Mash',
      currentStockGrams: 40000,
      lowStockThresholdGrams: 50000,
    },
  ],
  todayConsumedGrams: 20000,
  weeklyConsumedGrams: 20000,
  monthlyConsumedGrams: 20000,
  periodConsumedGrams: 20000,
  byFeedType: [],
  byFlock: [{ flockId: 5, flockReference: 'FLK-LAY-1', flockName: 'Layer Batch 1', consumedGrams: 20000, issuesCount: 1 }],
  byHouse: [{ houseId: 1, houseCode: 'LAY-01', houseName: 'North Layer 1', consumedGrams: 20000, issuesCount: 1 }],
  trend: [{ date: '2026-12-12', consumedGrams: 20000, receivedGrams: 60000 }],
  recentMovements: [sampleMovement],
};

const sampleFlock: FlockItem = {
  id: 5,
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

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({
    user: { id: 1, role: 'MANAGER', fullName: 'Manager', email: 'm@b.co', phone: null, status: 'ACTIVE' },
  });
  vi.spyOn(feedService, 'listTypes').mockResolvedValue([sampleFeedType]);
  vi.spyOn(feedService, 'summary').mockResolvedValue(sampleSummary);
  vi.spyOn(feedService, 'listMovements').mockResolvedValue({
    items: [sampleMovement],
    total: 1,
    page: 1,
    pageSize: 15,
  });
  vi.spyOn(flocksService, 'list').mockResolvedValue({ items: [sampleFlock], total: 1, page: 1, pageSize: 100 });
});

describe('FeedPage', () => {
  it('renders inventory, low-stock alerts, consumption summary, and movement history', async () => {
    renderFeed();
    expect(await screen.findByText(/LAY-MASH — Layers Mash: 40 kg remaining/)).toBeInTheDocument();
    expect(screen.getAllByText('40 kg').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Issue feed' })).toBeInTheDocument();
  });

  it('issues feed to a flock and surfaces insufficient-stock server errors', async () => {
    const issueSpy = vi
      .spyOn(feedService, 'recordIssue')
      .mockRejectedValueOnce(new ApiError(400, 'Insufficient stock for LAY-MASH: available 40 kg, requested 100 kg.'))
      .mockResolvedValueOnce({ movement: sampleMovement, deduplicated: false });

    renderFeed();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Issue feed' }));
    const dlg = screen.getByRole('dialog');

    await user.selectOptions(within(dlg).getByLabelText('Feed type'), '1');
    await user.selectOptions(within(dlg).getByLabelText('Active flock'), '5');
    await user.type(within(dlg).getByLabelText('Quantity issued (kg)'), '100');
    await user.click(within(dlg).getByRole('checkbox'));
    await user.click(within(dlg).getByRole('button', { name: 'Issue feed' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Insufficient stock for LAY-MASH');

    await user.clear(within(dlg).getByLabelText('Quantity issued (kg)'));
    await user.type(within(dlg).getByLabelText('Quantity issued (kg)'), '15');
    await user.click(within(dlg).getByRole('button', { name: 'Issue feed' }));
    await waitFor(() => expect(issueSpy).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('enforces read-only UI for WORKER', async () => {
    useAuthMock.mockReturnValue({
      user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' },
    });
    renderFeed();
    await screen.findByText(/LAY-MASH — Layers Mash: 40 kg remaining/);
    expect(screen.queryByRole('button', { name: 'Add feed type' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue feed' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adjust stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument();
  });
});
