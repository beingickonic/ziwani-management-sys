import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../components';
import { dashboardService } from '../services/dashboard';
import { auditService } from '../services/audit';
import { TodayPage } from './TodayPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));
vi.mock('../features/dashboard/DashboardActions', () => ({
  useDashboardActions: () => ({ openRecordEggs: vi.fn(), openRecordWeight: vi.fn(), notBuilt: vi.fn() }),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <TodayPage />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TodayPage', () => {
  it('renders live admin dashboard stats and awaiting-module slots for ADMIN', async () => {
    useAuthMock.mockReturnValue({ user: { id: 1, role: 'ADMIN', fullName: 'Admin', email: 'a@b.co', phone: null, status: 'ACTIVE' } });
    vi.spyOn(dashboardService, 'admin').mockResolvedValue({
      generatedAt: '2026-12-12T10:00:00.000Z',
      systemHealth: { status: 'ok', database: 'connected' },
      users: {
        total: 7,
        active: 5,
        pendingCustomers: 2,
        disabled: 0,
        lockedOut: 0,
        byRole: { ADMIN: 1, MANAGER: 1, WORKER: 2, DISPATCHER: 1, DRIVER: 0, CUSTOMER: 2 },
      },
      pendingCustomers: [
        { id: 10, fullName: 'Pending Buyer', email: 'buyer@test.co', phone: '+254700111222', address: null, createdAt: '2026-12-12T08:00:00.000Z' },
      ],
      recentActivity: [],
      unreadNotifications: 2,
      pendingModules: { houses: null, flocks: null, eggs: null, feed: null, health: null, finance: null, orders: null, deliveries: null },
    });
    vi.spyOn(auditService, 'list').mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 });

    renderPage();
    expect(await screen.findByText('Awaiting Flocks')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Admin dashboard' })).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getAllByText('Pending Buyer')).toHaveLength(2);
    expect(screen.queryByText(/Demonstration data\./)).not.toBeInTheDocument();
  });

  it('renders the demonstration farm view for WORKER', () => {
    useAuthMock.mockReturnValue({ user: { id: 2, role: 'WORKER', fullName: 'Worker', email: 'w@b.co', phone: null, status: 'ACTIVE' } });
    renderPage();
    expect(screen.getByText(/Demonstration data\./)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'House board' })).toBeInTheDocument();
  });
});
