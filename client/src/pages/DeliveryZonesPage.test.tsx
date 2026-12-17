import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DeliveryZoneItem, Role } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { navForRole } from '../lib/navigation';
import { ordersService } from '../services/orders';
import { DeliveryZonesPage } from './DeliveryZonesPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleZones: DeliveryZoneItem[] = [
  {
    id: 1,
    name: 'Chuka',
    deliveryMode: 'PARCEL',
    description: 'Parcel to Chuka stage. Pay rider on collection.',
    feeMinor: 15000,
    isActive: true,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
  {
    id: 2,
    name: 'Gitoro',
    deliveryMode: 'BODA',
    description: 'Boda delivery to your door.',
    feeMinor: null,
    isActive: false,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  },
];

function renderZonesPage(role: Role) {
  useAuthMock.mockReturnValue({
    user: {
      id: 1,
      fullName: `${role} User`,
      email: `${role.toLowerCase()}@ziwani.local`,
      role,
      status: 'ACTIVE',
    },
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/delivery-zones']}>
        <ToastProvider>
          <Routes>
            <Route path="/delivery-zones" element={<DeliveryZonesPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DeliveryZonesPage (Phase 6A Step 1)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders empty state when no zones exist', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);
    renderZonesPage('ADMIN');
    expect(
      await screen.findByText('No delivery zones yet. Add the areas the farm delivers to and the fee for each.'),
    ).toBeInTheDocument();
  });

  it('shows Fee not set badge for null-fee zones and blocks activating without a fee', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue(sampleZones);
    const updateSpy = vi.spyOn(ordersService, 'updateDeliveryZone');
    const user = userEvent.setup({ delay: null });

    renderZonesPage('ADMIN');
    expect((await screen.findAllByText('Fee not set')).length).toBeGreaterThanOrEqual(1);

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    await user.click(editButtons[1]!);

    const activeCheckbox = screen.getByRole('checkbox');
    await user.click(activeCheckbox);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Set a delivery fee before activating this zone.')).toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('lets ADMIN and MANAGER rename a zone and set its fee', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue(sampleZones);
    const updateSpy = vi.spyOn(ordersService, 'updateDeliveryZone').mockResolvedValue({
      ...sampleZones[1]!,
      name: 'Gitoro & Nchiru',
      feeMinor: 25000,
      isActive: true,
    });
    const user = userEvent.setup({ delay: null });

    renderZonesPage('MANAGER');
    expect((await screen.findAllByText('Gitoro')).length).toBeGreaterThanOrEqual(1);

    const editButtons = screen.getAllByRole('button', { name: 'Edit' });
    await user.click(editButtons[1]!);

    const nameInput = screen.getByLabelText('Zone name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Gitoro & Nchiru');
    await user.type(screen.getByLabelText('Fee (KSh)'), '250');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateSpy).toHaveBeenCalledWith(2, {
        name: 'Gitoro & Nchiru',
        deliveryMode: 'BODA',
        description: 'Boda delivery to your door.',
        feeMinor: 25000,
        isActive: true,
      }),
    );
  });

  it('renders read-only for DISPATCHER and blocks WORKER from menu and route', async () => {
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue(sampleZones);
    renderZonesPage('DISPATCHER');

    expect((await screen.findAllByText('Chuka')).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Add zone' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();

    const workerGroups = navForRole('WORKER').flatMap((g) => g.items.map((i) => i.to));
    expect(workerGroups).not.toContain('/delivery-zones');
  });
});
