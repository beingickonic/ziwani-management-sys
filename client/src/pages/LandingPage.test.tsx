import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../layouts/Sidebar';
import { farmFacts } from '../lib/farmFacts';
import { siteConfig } from '../lib/siteConfig';
import { LandingPage } from './LandingPage';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

const useAuthMock = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({ useAuth: () => useAuthMock() }));

function renderLanding(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/today" element={<div>Admin Today</div>} />
        <Route path="/home" element={<div>Customer Home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('LandingPage & Brand Assets', () => {
  beforeEach(() => {
    useAuthMock.mockReturnValue({ user: null, consumeSessionEndedMessage: () => null });
  });

  it('renders every landing page section and the four How ordering works steps without Who uses it', () => {
    renderLanding();

    expect(screen.getByRole('heading', { name: 'Run the whole poultry farm from one place' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Farm facts' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Keep every record in one place' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Know your feed, health and money' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sell and deliver from the same system' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Clear monthly summaries and reports' })).toBeInTheDocument();

    expect(screen.queryByRole('heading', { name: 'Who uses it' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How ordering works' })).toBeInTheDocument();
    const howLinks = screen.getAllByRole('link', { name: 'How it works' });
    expect(howLinks.length).toBeGreaterThanOrEqual(1);
    expect(howLinks.every((l) => l.getAttribute('href') === '#how-it-works')).toBe(true);

    const howSection = screen.getByRole('heading', { name: 'How ordering works' }).closest('section')!;
    const steps = howSection.querySelectorAll('ol > li');
    expect(steps).toHaveLength(4);
    expect(steps[2]).toHaveTextContent(siteConfig.paymentMethodLabel);

    expect(screen.getByRole('heading', { name: 'Order eggs and chicken directly from the farm' })).toBeInTheDocument();
    expect(screen.getByText('Customer accounts are approved by the farm office before first use.')).toBeInTheDocument();
  }, 15000);

  it('renders logo in top bar (color), footer (white), login (white), register (white), and sidebar (mark-white)', () => {
    const landing = renderLanding('/');
    const logos = screen.getAllByAltText('Ziwani Management');
    expect(logos).toHaveLength(2);
    expect(logos[0]!.getAttribute('src')).toContain('/brand/logo-color-');
    expect(logos[0]!.closest('a')).toHaveAttribute('href', '/');
    expect(Number(logos[0]!.getAttribute('width'))).toBeGreaterThan(0);
    expect(Number(logos[0]!.getAttribute('height'))).toBe(40);

    expect(logos[1]!.getAttribute('src')).toContain('/brand/logo-white-');
    expect(Number(logos[1]!.getAttribute('width'))).toBeGreaterThan(0);
    expect(Number(logos[1]!.getAttribute('height'))).toBe(36);
    landing.unmount();

    const loginView = renderLanding('/login');
    const loginLogo = screen.getByAltText('Ziwani Management');
    expect(loginLogo.getAttribute('src')).toContain('/brand/logo-color-');
    expect(loginLogo.closest('a')).toHaveAttribute('href', '/');
    expect(Number(loginLogo.getAttribute('height'))).toBe(48);
    loginView.unmount();

    const regView = renderLanding('/register');
    const regLogo = screen.getByAltText('Ziwani Management');
    expect(regLogo.getAttribute('src')).toContain('/brand/logo-color-');
    expect(regLogo.closest('a')).toHaveAttribute('href', '/');
    expect(Number(regLogo.getAttribute('height'))).toBe(48);
    regView.unmount();

    render(
      <MemoryRouter>
        <Sidebar role="ADMIN" onSignOut={() => {}} />
      </MemoryRouter>,
    );
    const sideMark = screen.getByAltText('Ziwani Management');
    expect(sideMark.getAttribute('src')).toContain('/brand/mark-white-');
    expect(Number(sideMark.getAttribute('height'))).toBe(28);
    expect(screen.getByText(siteConfig.farmName)).toBeInTheDocument();
  });

  it('renders renamed photo assets with alt text, width/height, lazy loading, and valid files in client/public', () => {
    const { container } = renderLanding('/');
    const imgs = screen.getAllByRole('img');
    expect(imgs).toHaveLength(5);

    const photos = imgs.filter((img) => img.getAttribute('alt') !== 'Ziwani Management');
    expect(photos).toHaveLength(3);
    expect(photos[0]!.getAttribute('src')).toContain('hero-pasture-houses-1024.jpg');
    expect(photos[1]!.getAttribute('src')).toContain('records-layer-house-1024.jpg');
    expect(photos[2]!.getAttribute('src')).toContain('sales-packing-broilers-1024.jpg');

    expect(photos[0]).toHaveAttribute('loading', 'eager');
    expect(photos[1]).toHaveAttribute('loading', 'lazy');
    expect(photos[2]).toHaveAttribute('loading', 'lazy');

    for (const img of imgs) {
      expect(img.getAttribute('alt')?.trim().length).toBeGreaterThan(5);
      expect(Number(img.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(img.getAttribute('height'))).toBeGreaterThan(0);
    }

    // Verify every src and srcset URL on the landing page exists on disk under client/public
    const publicDir = path.resolve(process.cwd(), 'public');
    const urls = new Set<string>();
    container.querySelectorAll('img[src]').forEach((el) => {
      const s = el.getAttribute('src');
      if (s) urls.add(s);
    });
    container.querySelectorAll('source[srcset], img[srcset]').forEach((el) => {
      const ss = el.getAttribute('srcset') ?? '';
      for (const part of ss.split(',')) {
        const url = part.trim().split(/\s+/)[0];
        if (url) urls.add(url);
      }
    });
    expect(urls.size).toBeGreaterThanOrEqual(8);
    for (const url of urls) {
      const filePath = path.join(publicDir, url.replace(/^\//, ''));
      expect(fs.existsSync(filePath), `Missing public asset: ${filePath}`).toBe(true);
    }
  });

  it('includes PNG favicon and apple-touch-icon links in index.html', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('href="/brand/favicon-32.png"');
    expect(html).toContain('href="/brand/apple-touch-icon.png"');
    expect(html).not.toContain('image/svg+xml');
  });

  it('redirects signed-in users to their role home page', () => {
    useAuthMock.mockReturnValue({ user: { id: 1, role: 'ADMIN', fullName: 'Admin' } });
    const adminRender = renderLanding('/');
    expect(screen.getByText('Admin Today')).toBeInTheDocument();
    adminRender.unmount();

    useAuthMock.mockReturnValue({ user: { id: 2, role: 'CUSTOMER', fullName: 'Buyer' } });
    renderLanding('/');
    expect(screen.getByText('Customer Home')).toBeInTheDocument();
  });

  it('routes Sign in, Create customer account, and Back to home links to the right routes', () => {
    renderLanding('/');
    const signInLinks = screen.getAllByRole('link', { name: /sign in/i });
    expect(signInLinks.every((l) => l.getAttribute('href') === '/login')).toBe(true);

    const registerLinks = screen.getAllByRole('link', { name: /create customer account|order from the farm/i });
    expect(registerLinks.every((l) => l.getAttribute('href') === '/register')).toBe(true);

    const loginView = renderLanding('/login');
    expect(loginView.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    loginView.unmount();

    const regView = renderLanding('/register');
    expect(regView.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  });

  it('renders farmFacts placeholders without crashing', () => {
    renderLanding();
    for (const fact of farmFacts) {
      expect(screen.getByText(fact.label)).toBeInTheDocument();
      expect(screen.getAllByText(fact.value).length).toBeGreaterThanOrEqual(1);
    }
  });
});
