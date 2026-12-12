import type { Role } from '@ziwani/shared';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { flatNav } from '../lib/navigation';

/** Finds modules you can open. Record search arrives with the modules themselves. */
export function ModuleSearch({ role, label = 'Search modules' }: { role: Role; label?: string }) {
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const q = query.trim().toLowerCase();
  const matches = q ? flatNav(role).filter((i) => i.label.toLowerCase().includes(q)) : [];

  const go = (to: string) => {
    setQuery('');
    navigate(to);
  };

  return (
    <div className="relative w-full">
      <label htmlFor="module-search" className="sr-only">
        {label}
      </label>
      <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
      <input
        id="module-search"
        type="search"
        value={query}
        placeholder="Search modules"
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches[0]) go(matches[0].to);
          if (e.key === 'Escape') setQuery('');
        }}
        className="block min-h-[40px] w-full rounded-control border border-border-strong bg-white py-2 pl-10 pr-3 text-body-md text-ink placeholder:text-ink-subtle"
      />
      {q ? (
        <ul className="absolute inset-x-0 top-full z-40 mt-xs rounded-panel border border-border bg-white py-xs">
          {matches.length === 0 ? (
            <li className="px-lg py-sm text-body-md text-ink-muted">No matching module</li>
          ) : (
            matches.map((m) => (
              <li key={m.to}>
                <button type="button" className="block w-full px-lg py-sm text-left text-body-md text-ink hover:bg-surface-subtle" onClick={() => go(m.to)}>
                  {m.label}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
