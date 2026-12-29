import { Suspense } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Panel } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { DashboardActionsProvider } from '../features/dashboard/DashboardActions';
import { BottomBar } from './BottomBar';
import { ModuleSearch } from './ModuleSearch';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export function RouteFallback() {
  return (
    <Panel>
      <div role="status" aria-live="polite" className="flex flex-col gap-md">
        <p className="text-body-md text-ink-muted">Loading page…</p>
        <div className="h-24 animate-pulse rounded-control bg-surface-subtle" />
        <div className="h-40 animate-pulse rounded-control bg-surface-subtle" />
      </div>
    </Panel>
  );
}

export function AppLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;

  const handleSignOut = () => {
    void signOut().then(() => navigate('/login', { replace: true }));
  };

  return (
    <DashboardActionsProvider>
      <div className="min-h-screen bg-paper">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-control focus:bg-white focus:px-md focus:py-sm"
        >
          Skip to content
        </a>
        <Sidebar role={user.role} onSignOut={handleSignOut} />
        <div className="lg:pl-sidebar-width">
          <TopBar user={user} />
          <main
            id="main"
            tabIndex={-1}
            className={
              user.role === 'CUSTOMER'
                ? 'mx-auto max-w-[1280px] px-lg pb-[calc(64px+env(safe-area-inset-bottom)+24px)] pt-lg lg:px-xl lg:pb-xl lg:pt-xl'
                : 'mx-auto max-w-[1280px] px-lg pb-[calc(theme(spacing.bottombar-height)+24px)] pt-lg lg:px-xl lg:pb-xl lg:pt-xl'
            }
          >
            <div className="mb-lg md:hidden">
              <ModuleSearch role={user.role} />
            </div>
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
        <BottomBar role={user.role} fullName={user.fullName} onSignOut={handleSignOut} />
      </div>
    </DashboardActionsProvider>
  );
}
