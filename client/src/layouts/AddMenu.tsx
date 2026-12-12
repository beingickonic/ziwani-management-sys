import { type Role } from '@ziwani/shared';
import { ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { buttonClasses } from '../components';
import { useDashboardActions } from '../features/dashboard/DashboardActions';

interface Entry {
  label: string;
  run: () => void;
  roles: readonly Role[];
  dividerBefore?: boolean;
}

export function AddMenu({ role }: { role: Role }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const { openRecordEggs, notBuilt } = useDashboardActions();

  const staff: readonly Role[] = ['ADMIN', 'MANAGER', 'WORKER'];
  const office: readonly Role[] = ['ADMIN', 'MANAGER'];
  const entries: Entry[] = [
    { label: 'Record eggs', run: () => openRecordEggs(), roles: staff },
    { label: 'Record mortality', run: notBuilt, roles: staff },
    { label: 'Log feed use', run: notBuilt, roles: staff },
    { label: 'Record vaccination', run: notBuilt, roles: staff },
    { label: 'Add expense', run: notBuilt, roles: office, dividerBefore: true },
    { label: 'New order', run: notBuilt, roles: office },
  ];
  const visible = entries.filter((e) => e.roles.includes(role));

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    wrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (visible.length === 0) return null;

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(wrapRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={buttonClasses('accent', 'px-3 sm:px-4')}
      >
        <Plus size={18} aria-hidden="true" />
        Add
        <ChevronDown size={16} aria-hidden="true" className="hidden sm:block" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Add a record"
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 z-40 mt-xs w-56 rounded-panel border border-border bg-white py-xs"
        >
          {visible.map((e) => (
            <div key={e.label}>
              {e.dividerBefore ? <div role="separator" className="my-xs border-t border-border" /> : null}
              <button
                type="button"
                role="menuitem"
                className={cn('block w-full px-lg py-sm text-left text-body-md text-ink hover:bg-surface-subtle')}
                onClick={() => {
                  setOpen(false);
                  e.run();
                }}
              >
                {e.label}
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
