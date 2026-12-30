import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DriverDeliveryItem } from '@ziwani/shared';
import { ROLE_HOME } from '@ziwani/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from '../app/RouteGuards';
import { ApiError } from '../lib/api';
import { driverService } from '../services/driver';
import { DriverPage } from './DriverPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function makeDelivery(overrides: Partial<DriverDeliveryItem> = {}): DriverDeliveryItem {
  return {
    id: 1,
    orderId: 101,
    orderNumber: 'ORD-101',
    deliveryMode: 'BODA',
    status: 'ASSIGNED',
    zoneName: 'Meru Town',
    zoneDescription: 'Boda delivery to your door.',
    deliveryFeeMinor: 15000,
    customerName: 'Grace Wanjiku',
    customerFirstName: 'Grace',
    customerPhone: '254712345678',
    deliveryAddress: 'Makutano Stage',
    dispatcherNote: 'Call at gate',
    attemptCount: 0,
    failureReason: null,
    assignedAt: '2026-12-17T08:00:00.000Z',
    dispatchedAt: null,
    deliveredAt: null,
    completedAt: null,
    createdAt: '2026-12-17T07:30:00.000Z',
    items: [{ name: '30-Egg Farm Tray', saleUnitLabel: '30-Egg Tray', quantityUnits: 2 }],
    ...overrides,
  };
}

describe('DriverPage and /driver access', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useAuthMock.mockReturnValue({
      user: { id: 10, role: 'DRIVER', fullName: 'Peter Kamau', email: 'driver@ziwani.local' },
      loading: false,
      refresh: vi.fn(),
    });
  });

  it('maps DRIVER home route to /driver', () => {
    expect(ROLE_HOME.DRIVER).toBe('/driver');
  });

  it('blocks non-DRIVER roles from /driver with 403 view', () => {
    useAuthMock.mockReturnValue({
      user: { id: 2, role: 'DISPATCHER', fullName: 'Dispatch User', email: 'dispatch@ziwani.local' },
      loading: false,
      refresh: vi.fn(),
    });

    function LocationEcho() {
      const loc = useLocation();
      return <span data-testid="loc">{loc.pathname}</span>;
    }

    render(
      <MemoryRouter initialEntries={['/driver']}>
        <Routes>
          <Route element={<RequireRole roles={['DRIVER']} />}>
            <Route path="/driver" element={<DriverPage />} />
          </Route>
          <Route path="/orders" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('My deliveries')).not.toBeInTheDocument();
    expect(screen.getByTestId('loc')).toHaveTextContent('/orders');
  });

  it('orders ON_ROUTE deliveries before ASSIGNED and PROBLEM', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([
      makeDelivery({ id: 1, orderNumber: 'ORD-ASSIGNED', status: 'ASSIGNED' }),
      makeDelivery({ id: 2, orderNumber: 'ORD-PROBLEM', status: 'PROBLEM', failureReason: 'Customer unreachable' }),
      makeDelivery({ id: 3, orderNumber: 'ORD-ROUTE', status: 'ON_ROUTE' }),
    ]);

    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await screen.findByText('ORD-ROUTE');
    const items = screen.getAllByRole('listitem').filter((li) => li.textContent?.includes('ORD-'));
    expect(items[0]).toHaveTextContent('ORD-ROUTE');
    expect(items[1]).toHaveTextContent('ORD-ASSIGNED');
    expect(items[2]).toHaveTextContent('ORD-PROBLEM');
  });

  it('shows transport fee, zone description, dispatcher note, and items without prices or payment codes', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([
      makeDelivery({
        id: 1,
        orderNumber: 'ORD-55',
        deliveryFeeMinor: 15000,
        zoneDescription: 'Boda delivery to your door.',
        dispatcherNote: 'Deliver before noon',
      }),
    ]);

    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await screen.findByText('ORD-55');
    expect(screen.getByText(/Transport fee: KSh 150/)).toBeInTheDocument();
    expect(screen.getByText('Boda delivery to your door.')).toBeInTheDocument();
    expect(screen.getByText(/Deliver before noon/)).toBeInTheDocument();
    expect(screen.getByText(/2 × 30-Egg Farm Tray/)).toBeInTheDocument();
    expect(screen.queryByText(/M-Pesa/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/PAID/i)).not.toBeInTheDocument();
  });

  it('Start delivery sends only one request on double tap', async () => {
    let resolveStart: () => void;
    const startPromise = new Promise<void>((res) => {
      resolveStart = res;
    });
    vi.spyOn(driverService, 'listDeliveries')
      .mockResolvedValueOnce([makeDelivery({ id: 5, status: 'ASSIGNED' })])
      .mockResolvedValueOnce([makeDelivery({ id: 5, status: 'ON_ROUTE' })]);
    const startSpy = vi.spyOn(driverService, 'startDelivery').mockImplementation(() => startPromise.then(() => ({ delivery: {} })));

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    const btn = await screen.findByRole('button', { name: 'Start delivery' });
    await user.dblClick(btn);
    expect(startSpy).toHaveBeenCalledTimes(1);
    resolveStart!();
    await waitFor(() => expect(screen.getByText('On route')).toBeInTheDocument());
  });

  it('Mark delivered requires confirmation showing orderNumber and customerName and sends once on double tap', async () => {
    vi.spyOn(driverService, 'listDeliveries')
      .mockResolvedValueOnce([makeDelivery({ id: 7, orderNumber: 'ORD-707', customerName: 'Mary Njeri', status: 'ON_ROUTE' })])
      .mockResolvedValueOnce([]);
    const deliverSpy = vi.spyOn(driverService, 'markDelivered').mockResolvedValue({ delivery: {} });

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Mark delivered' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('ORD-707');
    expect(dialog).toHaveTextContent('Mary Njeri');

    await user.dblClick(within(dialog).getByRole('button', { name: 'Confirm delivered' }));
    await waitFor(() => expect(deliverSpy).toHaveBeenCalledTimes(1));
  });

  it('Could not deliver submits reason and optional note', async () => {
    vi.spyOn(driverService, 'listDeliveries')
      .mockResolvedValueOnce([makeDelivery({ id: 8, status: 'ON_ROUTE' })])
      .mockResolvedValueOnce([makeDelivery({ id: 8, status: 'ASSIGNED', attemptCount: 1, failureReason: 'Wrong address: Gate locked' })]);
    const failSpy = vi.spyOn(driverService, 'failDelivery').mockResolvedValue({ delivery: {} });

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Could not deliver' }));
    await user.selectOptions(screen.getByLabelText('Reason'), 'WRONG_ADDRESS');
    await user.type(screen.getByLabelText('Note (optional)'), 'Gate locked');
    await user.click(screen.getByRole('button', { name: 'Submit report' }));

    await waitFor(() =>
      expect(failSpy).toHaveBeenCalledWith(8, { reason: 'WRONG_ADDRESS', note: 'Gate locked' }),
    );
  });

  it('shows No connection. Tap to try again on network error without losing card state', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValue([makeDelivery({ id: 9, orderNumber: 'ORD-NET', status: 'ASSIGNED' })]);
    const startSpy = vi
      .spyOn(driverService, 'startDelivery')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ delivery: {} });

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Start delivery' }));
    expect(await screen.findByText('No connection. Tap to try again')).toBeInTheDocument();
    expect(screen.getByText('ORD-NET')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Start delivery' }));
    await waitFor(() => expect(startSpy).toHaveBeenCalledTimes(2));
  });

  it('shows dispatcher-changed message on 404 and refreshes list', async () => {
    const listSpy = vi
      .spyOn(driverService, 'listDeliveries')
      .mockResolvedValueOnce([makeDelivery({ id: 11, orderNumber: 'ORD-GONE', status: 'ASSIGNED' })])
      .mockResolvedValueOnce([]);
    vi.spyOn(driverService, 'startDelivery').mockRejectedValueOnce(new ApiError(404, 'Delivery not found.'));

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Start delivery' }));
    expect(await screen.findByText('This delivery was changed by the dispatcher')).toBeInTheDocument();
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
  });

  it('shows the empty state "No deliveries assigned to you right now." when the driver has no deliveries', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('No deliveries assigned to you right now.')).toBeInTheDocument();
  });

  it('shows the dispatcher-changed message after an action on a delivery cancelled while the page was open, and the card disappears after refresh', async () => {
    vi.spyOn(driverService, 'listDeliveries')
      .mockResolvedValueOnce([makeDelivery({ id: 14, orderNumber: 'ORD-CANCELLED', status: 'ASSIGNED' })])
      .mockResolvedValue([]);
    vi.spyOn(driverService, 'startDelivery').mockRejectedValueOnce(
      new ApiError(409, 'This delivery has been cancelled.'),
    );

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('ORD-CANCELLED')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start delivery' }));

    expect(await screen.findByText('This delivery was changed by the dispatcher')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('ORD-CANCELLED')).not.toBeInTheDocument());
  });

  it('shows unpaid order message on 409 payment gate error', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([makeDelivery({ id: 12, status: 'ASSIGNED' })]);
    vi.spyOn(driverService, 'startDelivery').mockRejectedValueOnce(
      new ApiError(409, 'Order must be fully paid before dispatch or handover.'),
    );

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'Start delivery' }));
    expect(await screen.findByText('This order is not marked as paid yet. Ask the dispatcher.')).toBeInTheDocument();
  });

  it('renders tel link and safe Google Maps link', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([
      makeDelivery({ id: 13, customerPhone: '254712345678', deliveryAddress: 'Makutano', zoneName: 'Meru Town' }),
    ]);

    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    const tel = await screen.findByRole('link', { name: /Call 254712345678/ });
    expect(tel).toHaveAttribute('href', 'tel:254712345678');

    const maps = screen.getByRole('link', { name: 'Open in Maps' });
    expect(maps).toHaveAttribute('target', '_blank');
    expect(maps).toHaveAttribute('rel', 'noopener noreferrer');
    expect(maps.getAttribute('href')).toContain('https://www.google.com/maps/search/?api=1&query=');
  });

  it('History tab shows 30-day completed/failed items and hides phone and address for completed items', async () => {
    const recentIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const oldIso = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();

    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([
      makeDelivery({
        id: 20,
        orderNumber: 'ORD-DONE',
        status: 'DELIVERED',
        customerName: 'Alice',
        customerFirstName: 'Alice',
        customerPhone: null,
        deliveryAddress: null,
        zoneName: 'Meru Town',
        completedAt: recentIso,
      }),
      makeDelivery({
        id: 21,
        orderNumber: 'ORD-OLD',
        status: 'DELIVERED',
        customerName: 'Old',
        customerFirstName: 'Old',
        customerPhone: null,
        deliveryAddress: null,
        completedAt: oldIso,
      }),
    ]);

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await screen.findByText('No deliveries assigned to you right now.');
    await user.click(screen.getByRole('button', { name: 'History' }));

    expect(await screen.findByText('ORD-DONE')).toBeInTheDocument();
    expect(screen.getByText(/Alice · Meru Town/)).toBeInTheDocument();
    expect(screen.queryByText('ORD-OLD')).not.toBeInTheDocument();
    expect(screen.queryByText(/254/)).not.toBeInTheDocument();
  });

  it('for assigned PARCEL delivery hides Start delivery and Mark delivered and submits Hand to carrier', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValue([
      makeDelivery({
        id: 30,
        orderNumber: 'ORD-PARCEL-30',
        deliveryMode: 'PARCEL',
        status: 'ASSIGNED',
        zoneName: 'Chuka',
      }),
    ]);
    const handSpy = vi
      .spyOn(driverService, 'handToCarrier')
      .mockResolvedValueOnce({ delivery: { id: 30, status: 'HANDED_TO_CARRIER' } });

    const user = userEvent.setup({ delay: null });
    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    await screen.findByText('ORD-PARCEL-30');
    expect(screen.queryByRole('button', { name: 'Start delivery' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark delivered' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hand to carrier' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Carrier or vehicle'), 'Meru Shuttle KCA 123A');
    await user.type(within(dialog).getByLabelText('Parcel or receipt reference'), 'MS-4821');
    const stageInput = within(dialog).getByLabelText('Stage');
    await user.clear(stageInput);
    await user.type(stageInput, 'Chuka Stage');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm handover' }));

    await waitFor(() =>
      expect(handSpy).toHaveBeenCalledWith(30, {
        carrierName: 'Meru Shuttle KCA 123A',
        parcelReference: 'MS-4821',
        stageName: 'Chuka Stage',
      }),
    );
  });

  it('offsets the driver bottom tab bar past the desktop sidebar so Sign out is not overlapped', async () => {
    vi.spyOn(driverService, 'listDeliveries').mockResolvedValueOnce([]);

    render(
      <MemoryRouter>
        <DriverPage />
      </MemoryRouter>,
    );

    const nav = await screen.findByRole('navigation', { name: 'Driver navigation' });
    expect(nav.className).toContain('fixed');
    expect(nav.className).toContain('bottom-0');
    expect(nav.className).toContain('lg:left-sidebar-width');
  });
});
