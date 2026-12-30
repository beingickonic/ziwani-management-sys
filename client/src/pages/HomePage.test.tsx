import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuthUser } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { authService } from '../services/auth';
import { notificationsService } from '../services/notifications';
import { ordersService } from '../services/orders';
import {
  CustomerAccountPage,
  CustomerDeliveriesPage,
  CustomerNotificationsPage,
  CustomerOrdersPage,
  HomePage,
} from './HomePage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const sampleCustomer: AuthUser = {
  id: 12,
  email: 'derrick@example.com',
  fullName: 'Derrick Muriithi',
  phone: '+254712345678',
  address: 'Makutano, Meru',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00.000Z',
};

function renderWithProviders(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>{ui}</ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('Customer Portal (Phase 4A)', () => {
  it('renders personalized HomePage with View orders link, active orders, attention banner, and farm contact', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({
      items: [
        {
          id: 5,
          orderNumber: 'ZWN-20261215-ABC123',
          customerId: 12,
          customerName: 'Derrick Muriithi',
          status: 'PENDING_PAYMENT',
          paymentStatus: 'UNPAID',
          hasReportedPayment: false,
          fulfilmentMethod: 'FARM_COLLECTION',
          paymentMethod: 'MPESA_MANUAL',
          subtotalMinor: 45000,
          deliveryFeeMinor: 0,
          totalMinor: 45000,
          reservationExpiresAt: '2026-12-16T12:00:00.000Z',
          createdAt: '2026-12-15T00:00:00.000Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
    });

    renderWithProviders(<HomePage />);
    expect(screen.getByRole('heading', { name: 'Hello, Derrick' })).toBeInTheDocument();
    expect(screen.getByText('Ziwani Poultry Farm, Meru, Kenya')).toBeInTheDocument();
    expect(await screen.findByText('ZWN-20261215-ABC123')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View orders' })).toHaveAttribute('href', '/home/orders');
    expect(screen.getByText(/Needs your attention/i)).toBeInTheDocument();
    expect(screen.getByText('KSh 450')).toBeInTheDocument();
    expect(screen.queryByText(/loyalty|rewards|points/i)).not.toBeInTheDocument();
  });

  it('hides the active order strip and View orders button when there are no orders', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });

    renderWithProviders(<HomePage />);
    expect(await screen.findByRole('heading', { name: 'Hello, Derrick' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText('Loading your orders')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('region', { name: 'Active orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'View orders' })).not.toBeInTheDocument();
  });

  it('preserves stored casing on the first word of the customer name', async () => {
    useAuthMock.mockReturnValue({
      user: { ...sampleCustomer, fullName: 'derrick muriithi' },
      setAuthUser: vi.fn(),
    });
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });

    renderWithProviders(<HomePage />);
    expect(await screen.findByRole('heading', { name: 'Hello, derrick' })).toBeInTheDocument();
  });

  it('shows order error and retry on HomePage, then clears the error alert after retry', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    const spy = vi
      .spyOn(ordersService, 'listMine')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ items: [], total: 0, page: 1, pageSize: 10 });

    renderWithProviders(<HomePage />);
    const ordersAlert = await screen.findByRole('alert', { name: 'Could not load your orders.' });

    const user = userEvent.setup();
    await user.click(within(ordersAlert).getByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('alert', { name: 'Could not load your orders.' })).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('updates customer profile and password via CustomerAccountPage', async () => {
    const setAuthUser = vi.fn();
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser });

    const updatedUser: AuthUser = { ...sampleCustomer, fullName: 'Derrick K. Muriithi', address: 'Nairobi Road, Meru' };
    const updSpy = vi.spyOn(authService, 'updateProfile').mockResolvedValue({ user: updatedUser });
    const pwdSpy = vi
      .spyOn(authService, 'changePassword')
      .mockResolvedValue({ user: updatedUser, csrfToken: 'new-csrf-token' });

    renderWithProviders(<CustomerAccountPage />);
    const user = userEvent.setup();

    const nameInput = screen.getByLabelText('Full name');
    await user.clear(nameInput);
    await user.type(nameInput, 'Derrick K. Muriithi');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() => expect(updSpy).toHaveBeenCalledTimes(1));
    expect(setAuthUser).toHaveBeenCalledWith(updatedUser);

    await user.type(screen.getByLabelText('Current password'), 'OldPassword123!');
    await user.type(screen.getByLabelText('New password'), 'NewStrongPassword123!');
    await user.type(screen.getByLabelText('Confirm new password'), 'NewStrongPassword123!');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    await waitFor(() =>
      expect(pwdSpy).toHaveBeenCalledWith({
        currentPassword: 'OldPassword123!',
        newPassword: 'NewStrongPassword123!',
      }),
    );
    expect(setAuthUser).toHaveBeenCalledWith(updatedUser, 'new-csrf-token');
  });

  it('marks notifications read on CustomerNotificationsPage and renders honest unavailable pages for Orders and Deliveries', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    vi.spyOn(notificationsService, 'list').mockResolvedValue({
      unreadCount: 1,
      items: [
        {
          id: 7,
          userId: 12,
          type: 'INFO',
          title: 'Farm notice',
          body: 'Holiday hours update.',
          readAt: null,
          createdAt: '2026-12-12T08:00:00.000Z',
        },
      ],
    });
    const markAllSpy = vi.spyOn(notificationsService, 'markAllRead').mockResolvedValue(undefined);

    renderWithProviders(<CustomerNotificationsPage />);
    expect(await screen.findByText('Farm notice')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Mark all read' }));
    await waitFor(() => expect(markAllSpy).toHaveBeenCalledTimes(1));

    renderWithProviders(
      <>
        <CustomerOrdersPage />
        <CustomerDeliveriesPage />
      </>,
    );
    expect(screen.getByText('Online ordering is not enabled yet')).toBeInTheDocument();
    expect(screen.getByText('Delivery tracking is not enabled yet')).toBeInTheDocument();
  });
});
