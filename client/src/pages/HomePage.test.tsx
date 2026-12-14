import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuthUser } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { authService } from '../services/auth';
import { notificationsService } from '../services/notifications';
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
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
  it('renders personalized HomePage with live profile, unread count, notifications, and honest awaiting-module states', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    vi.spyOn(notificationsService, 'list').mockResolvedValue({
      unreadCount: 1,
      items: [
        {
          id: 1,
          userId: 12,
          type: 'ACCOUNT_APPROVED',
          title: 'Account approved',
          body: 'Welcome to Ziwani Poultry Farm.',
          readAt: null,
          createdAt: '2026-12-12T08:00:00.000Z',
        },
      ],
    });

    renderWithProviders(<HomePage />);
    expect(screen.getByRole('heading', { name: 'Welcome, Derrick Muriithi' })).toBeInTheDocument();
    expect(screen.getByText('Makutano, Meru')).toBeInTheDocument();
    expect(await screen.findByText('Account approved')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('Awaiting module')).toBeInTheDocument();
  });

  it('shows notification error and retry instead of misleading zero count, then renders empty state after retry', async () => {
    useAuthMock.mockReturnValue({ user: sampleCustomer, setAuthUser: vi.fn() });
    const spy = vi
      .spyOn(notificationsService, 'list')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ unreadCount: 0, items: [] });

    renderWithProviders(<HomePage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load notifications.');
    expect(screen.getByText('Unavailable')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No notifications yet')).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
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
