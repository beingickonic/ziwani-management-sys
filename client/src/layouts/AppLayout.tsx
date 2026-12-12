import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext';
import { DashboardActionsProvider } from '../features/dashboard/DashboardActions';
import { BottomBar } from './BottomBar';
import { ModuleSearch } from './ModuleSearch';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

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
          <main id="main" tabIndex={-1} className="mx-auto max-w-[1280px] px-lg pb-[calc(theme(spacing.bottombar-height)+24px)] pt-lg lg:px-xl lg:pb-xl lg:pt-xl">
            <div className="mb-lg md:hidden">
              <ModuleSearch role={user.role} />
            </div>
            <Outlet />
          </main>
        </div>
        <BottomBar role={user.role} fullName={user.fullName} onSignOut={handleSignOut} />
      </div>
    </DashboardActionsProvider>
  );
}
