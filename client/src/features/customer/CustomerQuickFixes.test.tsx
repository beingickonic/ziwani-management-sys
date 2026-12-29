import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AuthUser } from '@ziwani/shared';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components';
import { DashboardActionsProvider } from '../dashboard/DashboardActions';
import { ModuleSearch } from '../../layouts/ModuleSearch';
import { TopBar } from '../../layouts/TopBar';
import { cartService } from '../../services/cart';
import { notificationsService } from '../../services/notifications';
import { CustomerContactBlock, buildWhatsAppUrl } from './CustomerContactBlock';

const customerUser: AuthUser = {
  id: 12,
  email: 'jane@example.com',
  fullName: 'jane doe',
  phone: '0712345678',
  address: 'Meru',
  role: 'CUSTOMER',
  status: 'ACTIVE',
  createdAt: '2026-12-01T10:00:00.000Z',
};

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
}

function renderWithQuery(ui: React.ReactNode, initialEntry = '/home') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <DashboardActionsProvider>
            {ui}
            <Routes>
              <Route path="*" element={<LocationDisplay />} />
            </Routes>
          </DashboardActionsProvider>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('CustomerContactBlock & WhatsApp URL', () => {
  it('builds a valid wa.me URL for Kenyan mobile numbers with prefilled order text', () => {
    const url = buildWhatsAppUrl('0728 097 596');
    expect(url).toBe(
      `https://wa.me/254728097596?text=${encodeURIComponent('Hello Ziwani Poultry Farm, I have a question about my order')}`,
    );
  });

  it('returns null WhatsApp URL when phone is not a valid Kenyan mobile number', () => {
    expect(buildWhatsAppUrl('12345')).toBeNull();
    expect(buildWhatsAppUrl('')).toBeNull();
    expect(buildWhatsAppUrl(null)).toBeNull();
  });

  it('hides WhatsApp link when phone comes from fallback config while keeping tel and mailto links', () => {
    render(<CustomerContactBlock />);
    expect(screen.getByRole('link', { name: /0728 097 596/i })).toHaveAttribute('href', 'tel:0728097596');
    expect(screen.queryByRole('link', { name: /Chat on WhatsApp/i })).not.toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.some((a) => a.getAttribute('href')?.startsWith('mailto:'))).toBe(true);
  });

  it('shows WhatsApp link with safe external attributes when phone is explicitly configured', async () => {
    const mod = await import('../../lib/siteConfig');
    const original = mod.siteConfig.phoneConfigured;
    (mod.siteConfig as { phoneConfigured: boolean }).phoneConfigured = true;
    try {
      render(<CustomerContactBlock />);
      const wa = screen.getByRole('link', { name: /Chat on WhatsApp/i });
      expect(wa).toHaveAttribute('target', '_blank');
      expect(wa).toHaveAttribute('rel', 'noopener noreferrer');
    } finally {
      (mod.siteConfig as { phoneConfigured: boolean }).phoneConfigured = original;
    }
  });
});

describe('ModuleSearch role behaviour', () => {
  it('renders Search products for CUSTOMER and navigates to catalogue with query', async () => {
    renderWithQuery(<ModuleSearch role="CUSTOMER" />);
    const input = screen.getByPlaceholderText('Search products');
    const user = userEvent.setup();
    await user.type(input, 'eggs tray{Enter}');
    expect(screen.getByTestId('location')).toHaveTextContent('/home/products?search=eggs%20tray');
  });

  it('keeps Search modules for staff roles', () => {
    renderWithQuery(<ModuleSearch role="ADMIN" />);
    expect(screen.getByPlaceholderText('Search modules')).toBeInTheDocument();
  });
});

describe('TopBar notification bell badge', () => {
  it('hides the badge when unread count is 0', async () => {
    vi.spyOn(notificationsService, 'list').mockResolvedValue({ unreadCount: 0, items: [] });
    vi.spyOn(cartService, 'get').mockResolvedValue({ itemCount: 0, items: [], totalMinor: 0 } as never);
    renderWithQuery(<TopBar user={customerUser} />);
    const bell = await screen.findByRole('button', { name: 'Notifications, none unread' });
    expect(bell.querySelector('span')).toBeNull();
  });

  it('displays exact unread count up to 9', async () => {
    vi.spyOn(notificationsService, 'list').mockResolvedValue({ unreadCount: 5, items: [] });
    vi.spyOn(cartService, 'get').mockResolvedValue({ itemCount: 0, items: [], totalMinor: 0 } as never);
    renderWithQuery(<TopBar user={customerUser} />);
    const bell = await screen.findByRole('button', { name: 'Notifications, 5 unread' });
    expect(bell).toHaveTextContent('5');
  });

  it('caps unread badge at 9+ when unread count exceeds 9', async () => {
    vi.spyOn(notificationsService, 'list').mockResolvedValue({ unreadCount: 14, items: [] });
    vi.spyOn(cartService, 'get').mockResolvedValue({ itemCount: 0, items: [], totalMinor: 0 } as never);
    renderWithQuery(<TopBar user={customerUser} />);
    const bell = await screen.findByRole('button', { name: 'Notifications, 14 unread' });
    expect(bell).toHaveTextContent('9+');
  });
});
