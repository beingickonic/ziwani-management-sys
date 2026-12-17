import type { Role } from '@ziwani/shared';
import { LogOut } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { BrandMark } from '../components';
import { cn } from '../lib/cn';
import { navForRole } from '../lib/navigation';
import { siteConfig } from '../lib/siteConfig';

interface SidebarProps {
  role: Role;
  onSignOut: () => void;
}

export function Sidebar({ role, onSignOut }: SidebarProps) {
  return (
    <aside className="on-pine fixed inset-y-0 left-0 hidden w-sidebar-width flex-col bg-pine text-white lg:flex">
      <div className="flex items-center gap-md border-b border-pine-muted px-lg py-lg">
        <BrandMark variant="white" height={28} alt="Ziwani Management" />
        <div className="min-w-0">
          <p className="text-section-title">{siteConfig.farmName}</p>
          <p className="text-body-md text-paper">{siteConfig.location}</p>
        </div>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto py-md">
        {navForRole(role).map((group) => (
          <div key={group.label} className="mb-md">
            <p className="px-lg pb-xs pt-sm text-label-sm text-paper/80">{group.label}</p>
            <ul>
              {group.items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end={to === '/home'}
                    className={({ isActive }) =>
                      cn(
                        'flex min-h-[40px] items-center gap-md border-l-4 px-lg py-sm text-body-medium transition-colors duration-state-change',
                        isActive
                          ? 'border-paper bg-pine-hover text-white'
                          : 'border-transparent text-paper hover:bg-pine-muted hover:text-white',
                      )
                    }
                  >
                    <Icon size={18} aria-hidden="true" />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-pine-muted p-md">
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-[40px] w-full items-center gap-md rounded-control px-md py-sm text-body-medium text-paper transition-colors duration-state-change hover:bg-pine-muted hover:text-white"
        >
          <LogOut size={18} aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
  );
}
