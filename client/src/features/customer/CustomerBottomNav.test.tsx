import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import type { AuthUser } from '@ziwani/shared';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components';
import { BottomBar } from '../../layouts/BottomBar';
import { Sidebar } from '../../layouts/Sidebar';
import { TopBar } from '../../layouts/TopBar';
import { CustomerAccountPage } from '../../pages/HomePage';
import { cartService } from '../../services/cart';
import { notificationsService } from '../../services/notifications';
import { DashboardActionsProvider } from '../dashboard/DashboardActions';

const useAuthMock = vi.fn();
vi.mock('../auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

const customerUser: AuthUser = {
  id: 12,
  email: 'jane@example.com',
  fullName: 'Jane Doe',
  phone: '0712345678',
  address: 'Meru',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00.000Z',
};

function renderAt(ui: React.ReactNode, initialEntry = '/home') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <DashboardActionsProvider>{ui}</DashboardActionsProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useAuthMock.mockReturnValue({ user: customerUser, setAuthUser: vi.fn() });
  vi.spyOn(notificationsService, 'list').mockResolvedValue({ unreadCount: 2, items: [] });
  vi.spyOn(cartService, 'get').mockResolvedValue({ itemCount: 1, items: [], totalMinor: 45000 } as never);
});

describe('Part C — Phone-first customer navigation', () => {
  it('renders exactly four customer bottom tabs (Home, Shop, Orders, Account) below lg with safe-area padding and >=44px targets', () => {
    renderAt(<BottomBar role="CUSTOMER" fullName="Jane Doe" onSignOut={vi.fn()} />, '/home');
    const nav = screen.getByRole('navigation', { name: 'Customer navigation' });
    expect(nav.className).toContain('fixed');
    expect(nav.className).toContain('bottom-0');
    expect(nav.className).toContain('lg:hidden');
    expect(nav.className).toContain('pb-[env(safe-area-inset-bottom)]');

    const links = within(nav).getAllByRole('link');
    expect(links).toHaveLength(4);
    expect(links.map((l) => [l.textContent, l.getAttribute('href')])).toEqual([
      ['Home', '/home'],
      ['Shop', '/home/products'],
      ['Orders', '/home/orders'],
      ['Account', '/home/account'],
    ]);
    for (const link of links) {
      expect(link.className).toContain('min-h-[44px]');
      expect(link.className).toContain('min-w-[44px]');
      expect(link.className).toContain('h-[60px]');
    }
    expect(within(nav).queryByRole('button', { name: 'More' })).not.toBeInTheDocument();
  });

  it('marks only Home active on /home with aria-current="page"', () => {
    renderAt(<BottomBar role="CUSTOMER" fullName="Jane Doe" onSignOut={vi.fn()} />, '/home');
    const nav = screen.getByRole('navigation', { name: 'Customer navigation' });
    const home = within(nav).getByRole('link', { name: 'Home' });
    const shop = within(nav).getByRole('link', { name: 'Shop' });
    expect(home).toHaveAttribute('aria-current', 'page');
    expect(home.className).toContain('border-pine');
    expect(shop).not.toHaveAttribute('aria-current');
  });

  it('marks Shop active on nested product detail routes', () => {
    renderAt(<BottomBar role="CUSTOMER" fullName="Jane Doe" onSignOut={vi.fn()} />, '/home/products/7');
    const nav = screen.getByRole('navigation', { name: 'Customer navigation' });
    expect(within(nav).getByRole('link', { name: 'Shop' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('marks Orders active on nested order detail routes', () => {
    renderAt(<BottomBar role="CUSTOMER" fullName="Jane Doe" onSignOut={vi.fn()} />, '/home/orders/42');
    const nav = screen.getByRole('navigation', { name: 'Customer navigation' });
    expect(within(nav).getByRole('link', { name: 'Orders' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('marks Account active on /home/account', () => {
    renderAt(<BottomBar role="CUSTOMER" fullName="Jane Doe" onSignOut={vi.fn()} />, '/home/account');
    const nav = screen.getByRole('navigation', { name: 'Customer navigation' });
    expect(within(nav).getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps the CUSTOMER sidebar rendered for desktop widths (hidden below lg, flex at lg+)', () => {
    renderAt(<Sidebar role="CUSTOMER" onSignOut={vi.fn()} />, '/home');
    const aside = screen.getByRole('complementary');
    expect(aside.className).toContain('hidden');
    expect(aside.className).toContain('lg:flex');
    expect(within(aside).getByRole('link', { name: 'Help and support' })).toHaveAttribute('href', '/home/support');
  });

  it('leaves ADMIN, DRIVER, and DISPATCHER bottom bars unaffected with More button', () => {
    const { unmount: u1 } = renderAt(<BottomBar role="ADMIN" fullName="Admin" onSignOut={vi.fn()} />, '/today');
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Today' })).toBeInTheDocument();
    u1();

    const { unmount: u2 } = renderAt(<BottomBar role="DRIVER" fullName="Driver" onSignOut={vi.fn()} />, '/driver');
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My deliveries' })).toBeInTheDocument();
    u2();

    renderAt(<BottomBar role="DISPATCHER" fullName="Dispatch" onSignOut={vi.fn()} />, '/orders');
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deliveries' })).toBeInTheDocument();
  });

  it('keeps Help and support reachable from CustomerAccountPage and cart/bell accessible in TopBar', async () => {
    renderAt(
      <>
        <TopBar user={customerUser} />
        <CustomerAccountPage />
      </>,
      '/home/account',
    );
    expect(await screen.findByRole('link', { name: 'Cart, 1 items' })).toHaveAttribute('href', '/home/cart');
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Help and support' })).toHaveAttribute('href', '/home/support');
  });
});
