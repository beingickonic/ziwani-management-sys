import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DispatchDeliveryItem, Role } from '@ziwani/shared';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { navForRole } from '../lib/navigation';
import { deliveriesService } from '../services/deliveries';
import { DeliveriesPage } from './DeliveriesPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const bodaItem: DispatchDeliveryItem = {
  id: 1,
  orderId: 101,
  orderNumber: 'ZWN-BODA-01',
  orderStatus: 'CONFIRMED',
  paymentStatus: 'PAID',
  deliveryMode: 'BODA',
  status: 'PENDING',
  zoneId: 1,
  zoneName: 'Meru Town',
  zoneDescription: 'Boda to door.',
  deliveryFeeMinor: 15000,
  customerName: 'Grace Wanjiku',
  customerPhone: '+254712345678',
  deliveryAddress: 'Makutano',
  driverId: null,
  driverName: null,
  riderName: null,
  riderPhone: null,
  carrierName: null,
  parcelReference: null,
  stageName: null,
  attemptCount: 0,
  failureReason: null,
  dispatcherNote: null,
  assignedAt: null,
  dispatchedAt: null,
  deliveredAt: null,
  completedAt: null,
  customerConfirmedAt: null,
  createdAt: '2026-12-17T08:00:00.000Z',
  items: [{ productId: 1, name: 'Eggs Tray', saleUnitLabel: 'Tray', quantityUnits: 2 }],
};

const parcelItem: DispatchDeliveryItem = {
  ...bodaItem,
  id: 2,
  orderId: 102,
  orderNumber: 'ZWN-PARCEL-02',
  deliveryMode: 'PARCEL',
  zoneName: 'Chuka',
};

const staleParcelProblem: DispatchDeliveryItem = {
  ...parcelItem,
  id: 3,
  orderId: 103,
  orderNumber: 'ZWN-STALE-03',
  status: 'HANDED_TO_CARRIER',
  carrierName: 'Meru Shuttle',
  parcelReference: 'MS-99',
  stageName: 'Chuka Stage',
  dispatchedAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString(),
};

function renderDeliveries(role: Role = 'DISPATCHER') {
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
      <MemoryRouter initialEntries={['/deliveries']}>
        <ToastProvider>
          <Routes>
            <Route path="/deliveries" element={<DeliveriesPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DeliveriesPage (Phase 6A Step 3)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(deliveriesService, 'listDrivers').mockResolvedValue([
      { id: 9, fullName: 'Peter Kamau', phone: '+254711222333' },
    ]);
  });

  it('tabs query and display the right deliveries', async () => {
    const listSpy = vi
      .spyOn(deliveriesService, 'list')
      .mockResolvedValue({ items: [bodaItem], total: 1, page: 1, pageSize: 50 });
    const user = userEvent.setup({ delay: null });

    renderDeliveries('DISPATCHER');
    expect((await screen.findAllByText('ZWN-BODA-01')).length).toBeGreaterThanOrEqual(1);
    expect(listSpy).toHaveBeenCalledWith({ tab: 'READY', page: 1, pageSize: 50 });

    await user.click(screen.getByRole('tab', { name: 'On the way' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ tab: 'ON_THE_WAY', page: 1, pageSize: 50 }));

    await user.click(screen.getByRole('tab', { name: 'Done' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ tab: 'DONE', page: 1, pageSize: 50 }));

    await user.click(screen.getByRole('tab', { name: 'Problems' }));
    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ tab: 'PROBLEMS', page: 1, pageSize: 50 }));
  });

  it('renders different actions for BODA vs PARCEL rows', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [bodaItem, parcelItem],
      total: 2,
      page: 1,
      pageSize: 50,
    });
    renderDeliveries('DISPATCHER');

    expect((await screen.findAllByRole('button', { name: 'Assign rider' })).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Hand to carrier' }).length).toBeGreaterThanOrEqual(1);
  });

  it('validates outside rider name and Kenyan phone before submitting', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [bodaItem],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    const assignSpy = vi.spyOn(deliveriesService, 'assign');
    const user = userEvent.setup({ delay: null });

    renderDeliveries('DISPATCHER');
    const assignBtns = await screen.findAllByRole('button', { name: 'Assign rider' });
    await user.click(assignBtns[0]!);

    await user.click(screen.getByRole('button', { name: 'Outside rider' }));
    await user.type(screen.getByLabelText('Outside rider name'), 'Joseph');
    await user.type(screen.getByLabelText('Outside rider phone'), '12345');

    const modalSubmit = screen.getAllByRole('button', { name: 'Assign rider' }).pop()!;
    await user.click(modalSubmit);

    expect(
      await screen.findByText('Enter a valid Kenyan mobile number (07XX, 01XX, or +254...).'),
    ).toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();
  });

  it('shows unpaid warning on unpaid orders and restricts payment override control to ADMIN and MANAGER', async () => {
    const unpaidAssigned: DispatchDeliveryItem = {
      ...bodaItem,
      status: 'ASSIGNED',
      paymentStatus: 'UNPAID',
      driverId: 9,
      driverName: 'Peter Kamau',
    };
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [unpaidAssigned],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    const user = userEvent.setup({ delay: null });

    // DISPATCHER sees warning without override checkbox
    const view1 = renderDeliveries('DISPATCHER');
    expect((await screen.findAllByText('Payment required before dispatch')).length).toBeGreaterThanOrEqual(1);
    const startBtns = screen.getAllByRole('button', { name: 'Start delivery' });
    await user.click(startBtns[0]!);
    expect(await screen.findByText('Order is not fully paid')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    view1.unmount();

    // ADMIN sees override checkbox
    renderDeliveries('ADMIN');
    const adminStartBtns = await screen.findAllByRole('button', { name: 'Start delivery' });
    await user.click(adminStartBtns[0]!);
    expect(await screen.findByText('Order is not fully paid')).toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  it('shows stale parcels in Problems tab with customer tel link and handover age', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [staleParcelProblem],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    const user = userEvent.setup({ delay: null });

    renderDeliveries('DISPATCHER');
    await user.click(screen.getByRole('tab', { name: 'Problems' }));

    expect((await screen.findAllByText('4 days since handover')).length).toBeGreaterThanOrEqual(1);
    const phoneLinks = screen.getAllByRole('link', { name: '+254712345678' });
    expect(phoneLinks[0]).toHaveAttribute('href', 'tel:+254712345678');
  });

  it('renders mobile cards container alongside desktop table', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [bodaItem],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    const { container } = renderDeliveries('DISPATCHER');
    expect((await screen.findAllByText('ZWN-BODA-01')).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector('ul.md\\:hidden')).not.toBeNull();
    expect(container.querySelector('div.hidden.overflow-x-auto.md\\:block')).not.toBeNull();
  });

  it('removes customer Deliveries nav item', () => {
    const customerPaths = navForRole('CUSTOMER').flatMap((g) => g.items.map((i) => i.to));
    expect(customerPaths).not.toContain('/home/deliveries');
  });

  it('renders calm empty states for every tab', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
    const user = userEvent.setup({ delay: null });

    renderDeliveries('DISPATCHER');
    expect(await screen.findByText('No orders ready to dispatch')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'On the way' }));
    expect(await screen.findByText('No deliveries on the way')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Done' }));
    expect(await screen.findByText('No completed deliveries yet')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Problems' }));
    expect(await screen.findByText('No delivery problems right now')).toBeInTheDocument();
  });

  it('shows Assign driver and Hand to carrier on PARCEL deliveries and hides Outside rider option', async () => {
    vi.spyOn(deliveriesService, 'list').mockResolvedValue({
      items: [parcelItem],
      total: 1,
      page: 1,
      pageSize: 50,
    });
    const user = userEvent.setup({ delay: null });

    renderDeliveries('DISPATCHER');
    expect((await screen.findAllByText('ZWN-PARCEL-02')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Assign driver' }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByRole('button', { name: 'Hand to carrier' }).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getAllByRole('button', { name: 'Assign driver' })[0]!);
    expect(await screen.findByText('Assign driver · ZWN-PARCEL-02')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Outside rider' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Active driver')).toBeInTheDocument();
  });
});
