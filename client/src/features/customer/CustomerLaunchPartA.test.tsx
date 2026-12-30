import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '../../components';
import { AuthProvider, SESSION_ENDED_MESSAGE, useAuth } from '../auth/AuthContext';
import { ApiError } from '../../lib/api';
import { HomePage } from '../../pages/HomePage';
import { LoginPage } from '../../pages/LoginPage';
import { authService } from '../../services/auth';
import { cartService } from '../../services/cart';
import { catalogueService } from '../../services/catalogue';
import { ordersService } from '../../services/orders';

const CUSTOMER_USER = {
  id: 42,
  email: 'buyer@example.com',
  fullName: 'Wanjiku Mwangi',
  phone: '0712000111',
  address: 'Makutano Road',
  role: 'CUSTOMER' as const,
  status: 'ACTIVE' as const,
  codApproved: false,
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function renderWithProviders(ui: React.ReactElement, retryDelay = 0) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, retryDelay },
    },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <ToastProvider>
            <AuthProvider>{ui}</AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  };
}

function makeCatalogueItem(id: number, name: string) {
  return {
    id,
    sku: `SKU-${id}`,
    name,
    category: 'EGGS' as const,
    description: null,
    saleUnitLabel: 'tray',
    unitPriceMinor: 45000,
    minOrderQty: 1,
    maxOrderQty: 20,
    imageUrl: null,
    availabilityStatus: 'IN_STOCK' as const,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Customer Launch (Part A)', () => {
  it('renders skeleton placeholders while loading then replaces them with loaded data', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    let resolveOrders!: (v: { items: []; total: number; page: number; pageSize: number }) => void;
    let resolveCatalogue!: (v: ReturnType<typeof makeCatalogueItem>[]) => void;

    vi.spyOn(ordersService, 'listMine').mockReturnValue(
      new Promise((resolve) => {
        resolveOrders = resolve;
      }),
    );
    vi.spyOn(catalogueService, 'list').mockReturnValue(
      new Promise((resolve) => {
        resolveCatalogue = resolve;
      }),
    );
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);

    renderWithProviders(<HomePage />);

    expect(await screen.findByLabelText('Loading your orders')).toBeInTheDocument();
    expect(screen.getByLabelText('Loading products')).toBeInTheDocument();

    await act(async () => {
      resolveOrders({ items: [], total: 0, page: 1, pageSize: 10 });
      resolveCatalogue([makeCatalogueItem(1, 'Fresh Tray Eggs')]);
    });

    expect(await screen.findByText('Fresh Tray Eggs')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText('Loading your orders')).not.toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Loading products')).not.toBeInTheDocument();
  });

  it('shows the slow-start message at 3 seconds, not before, and clears it when settled', async () => {
    vi.useFakeTimers();
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    let resolveOrders!: (v: { items: []; total: number; page: number; pageSize: number }) => void;

    vi.spyOn(ordersService, 'listMine').mockReturnValue(
      new Promise((resolve) => {
        resolveOrders = resolve;
      }),
    );
    vi.spyOn(catalogueService, 'list').mockResolvedValue([]);
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);

    renderWithProviders(<HomePage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.queryByText('Waking up the server, one moment')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(2999);
    });
    expect(screen.queryByText('Waking up the server, one moment')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('Waking up the server, one moment')).toBeInTheDocument();

    await act(async () => {
      resolveOrders({ items: [], total: 0, page: 1, pageSize: 10 });
      await vi.runAllTimersAsync();
    });
    expect(screen.queryByText('Waking up the server, one moment')).not.toBeInTheDocument();
  });

  it('retries a failing Home GET query exactly once and never retries a mutation', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    const ordersSpy = vi
      .spyOn(ordersService, 'listMine')
      .mockRejectedValue(new ApiError(503, 'Unavailable'));
    vi.spyOn(catalogueService, 'list').mockResolvedValue([makeCatalogueItem(1, 'Fresh Tray Eggs')]);
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);
    const cartSpy = vi
      .spyOn(cartService, 'upsertItem')
      .mockRejectedValue(new ApiError(503, 'Unavailable'));

    renderWithProviders(<HomePage />, 0);

    await waitFor(() => {
      expect(ordersSpy).toHaveBeenCalledTimes(2);
    });
    expect(await screen.findByText('Could not load your orders.')).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Add to cart' }));
    await waitFor(() => {
      expect(cartSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('shows an independent error and retry button when catalogue fails while orders still render', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
    });
    vi.spyOn(catalogueService, 'list').mockRejectedValue(new ApiError(500, 'Server error'));
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);

    renderWithProviders(<HomePage />, 0);

    expect(await screen.findByText('Could not load products right now.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText('Loading your orders')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('shows the session-ended message when an active session gets 401 and clears it after display', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });

    function Probe() {
      const { user, sessionEndedMessage } = useAuth();
      return (
        <div>
          <span data-testid="user">{user ? user.email : 'none'}</span>
          <span data-testid="msg">{sessionEndedMessage ?? 'empty'}</span>
          {!user ? <LoginPage /> : null}
        </div>
      );
    }

    renderWithProviders(<Probe />);
    expect(await screen.findByTestId('user')).toHaveTextContent(CUSTOMER_USER.email);

    await act(async () => {
      // Simulate a 401 from an authenticated API request triggering the global handler
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      const { api } = await import('../../lib/api');
      await api('/api/orders/mine').catch(() => undefined);
    });

    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeInTheDocument();
    expect(screen.getByTestId('msg')).toHaveTextContent('empty');
  });

  it('does not show the session-ended message on first unauthenticated visit or failed login', async () => {
    vi.spyOn(authService, 'me').mockRejectedValue(new ApiError(401, 'Unauthorized'));
    vi.spyOn(authService, 'login').mockRejectedValue(new ApiError(401, 'Wrong email or password.'));

    renderWithProviders(<LoginPage />);

    await waitFor(() => {
      expect(screen.queryByText(SESSION_ENDED_MESSAGE)).not.toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nobody@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'WrongPass123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Wrong email or password.')).toBeInTheDocument();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE)).not.toBeInTheDocument();
  });

  it('does not show the session-ended message after an intentional sign-out', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    vi.spyOn(authService, 'logout').mockResolvedValue(undefined);

    function SignOutProbe() {
      const { user, signOut } = useAuth();
      return (
        <div>
          {user ? (
            <button type="button" onClick={() => void signOut()}>
              Sign out
            </button>
          ) : (
            <LoginPage />
          )}
        </div>
      );
    }

    renderWithProviders(<SignOutProbe />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText(SESSION_ENDED_MESSAGE)).not.toBeInTheDocument();
  });

  it('does not cause a redirect loop between /login and a protected route after a 401', async () => {
    vi.spyOn(authService, 'me').mockResolvedValue({ user: CUSTOMER_USER, csrfToken: 'csrf-1' });
    vi.spyOn(ordersService, 'listMine').mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 10,
    });
    vi.spyOn(catalogueService, 'list').mockResolvedValue([]);
    vi.spyOn(ordersService, 'listDeliveryZones').mockResolvedValue([]);

    const visited: string[] = [];
    function RouteWatcher() {
      const { pathname } = useLocation();
      visited.push(pathname);
      return null;
    }
    function ProtectedRoute({ children }: { children: React.ReactNode }) {
      const { user, loading } = useAuth();
      if (loading) return null;
      if (!user) return <Navigate to="/login" replace />;
      return <>{children}</>;
    }

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, retryDelay: 0 } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/home']}>
          <ToastProvider>
            <AuthProvider>
              <RouteWatcher />
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route
                  path="/home"
                  element={
                    <ProtectedRoute>
                      <HomePage />
                    </ProtectedRoute>
                  }
                />
              </Routes>
            </AuthProvider>
          </ToastProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'Hello, Wanjiku' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByLabelText('Loading your orders')).not.toBeInTheDocument();
    });

    await act(async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
      const { api } = await import('../../lib/api');
      await api('/api/orders/mine').catch(() => undefined);
    });

    expect(await screen.findByText(SESSION_ENDED_MESSAGE)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
    const loginVisits = visited.filter((p) => p === '/login').length;
    expect(loginVisits).toBeGreaterThanOrEqual(1);
    expect(loginVisits).toBeLessThanOrEqual(2);
    expect(visited.length).toBeLessThanOrEqual(6);
  });

  it('has a valid manifest.webmanifest with required fields and icon files under 40 KB', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    const manifestPath = path.join(publicDir, 'manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      id: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };

    expect(manifest.name).toBe('Ziwani Poultry Farm');
    expect(manifest.short_name).toBe('Ziwani');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.id).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toBe('#1F4D3A');
    expect(manifest.background_color).toBe('#F6F4EE');
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      const iconFile = path.join(publicDir, icon.src.replace(/^\//, ''));
      expect(fs.existsSync(iconFile), `missing icon ${icon.src}`).toBe(true);
      expect(fs.statSync(iconFile).size, `${icon.src} exceeds 40 KB`).toBeLessThan(40 * 1024);
    }
    expect(manifest.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512')).toBe(true);
  });

  it('links manifest.webmanifest, theme-color, and apple-touch-icon in index.html', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('name="theme-color" content="#1F4D3A"');
    expect(html).toContain('rel="apple-touch-icon"');
  });
});
