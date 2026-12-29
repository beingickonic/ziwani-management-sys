import type { Role } from '@ziwani/shared';
import { LogOut, Menu } from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Drawer } from '../components';
import { cn } from '../lib/cn';
import { bottomTabsForRole, moreItemsForRole } from '../lib/navigation';

interface BottomBarProps {
  role: Role;
  fullName: string;
  onSignOut: () => void;
}

export function BottomBar({ role, fullName, onSignOut }: BottomBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const tabs = bottomTabsForRole(role);
  const more = moreItemsForRole(role);

  if (role === 'CUSTOMER') {
    return (
      <nav
        aria-label="Customer navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/home'}
            className={({ isActive }) =>
              cn(
                'flex h-[60px] min-h-[44px] min-w-[44px] flex-1 flex-col items-center justify-center gap-xs px-xs text-label-sm',
                isActive
                  ? 'border-t-4 border-pine font-semibold text-pine'
                  : 'border-t-4 border-transparent text-ink-muted',
              )
            }
          >
            <Icon size={20} aria-hidden="true" />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    );
  }

  const tabClass = 'flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-xs px-xs text-label-sm';

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex h-bottombar-height border-t border-border bg-white lg:hidden"
      >
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => cn(tabClass, isActive ? 'border-t-4 border-pine text-pine' : 'border-t-4 border-transparent text-ink-muted')}
          >
            <Icon size={20} aria-hidden="true" />
            <span className="truncate">{label}</span>
          </NavLink>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => setMoreOpen(true)} className={cn(tabClass, 'border-t-4 border-transparent text-ink-muted')}>
          <Menu size={20} aria-hidden="true" />
          More
        </button>
      </nav>

      <Drawer open={moreOpen} onClose={() => setMoreOpen(false)} title="More" side="bottom">
        <p className="px-lg pt-md text-label-sm text-ink-muted">Signed in as {fullName}</p>
        <ul className="py-sm">
          {more.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <Link to={to} onClick={() => setMoreOpen(false)} className="flex min-h-[48px] items-center gap-md px-lg py-sm text-body-md text-ink hover:bg-surface-subtle">
                <Icon size={18} aria-hidden="true" />
                {label}
              </Link>
            </li>
          ))}
          <li className="mt-sm border-t border-border pt-sm">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onSignOut();
              }}
              className="flex min-h-[48px] w-full items-center gap-md px-lg py-sm text-body-md text-ink hover:bg-surface-subtle"
            >
              <LogOut size={18} aria-hidden="true" />
              Sign out
            </button>
          </li>
        </ul>
      </Drawer>
    </>
  );
}
