import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { buttonClasses, IconButton } from '../../components';
import { siteConfig } from '../../lib/siteConfig';

const links = [
  { href: '#features', label: 'Features' },
  { href: '#who-uses-it', label: 'Who uses it' },
  { href: '#contact', label: 'Contact' },
];

export function LandingHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-paper">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-lg px-lg lg:px-xl">
        <Link to="/" className="rounded-control text-section-title text-pine">
          Ziwani Management
          <span className="sr-only">, {siteConfig.farmName}</span>
        </Link>
        <nav aria-label="Primary" className="hidden items-center gap-xl lg:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="rounded-control text-label-md text-ink-muted hover:text-ink">
              {l.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-md lg:flex">
          <Link to="/login" className={buttonClasses('secondary')}>
            Sign in
          </Link>
          <Link to="/register" className={buttonClasses('primary')}>
            Create customer account
          </Link>
        </div>
        <IconButton
          icon={open ? X : Menu}
          label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="landing-mobile-menu"
          className="lg:hidden"
          onClick={() => setOpen((v) => !v)}
        />
      </div>
      {open ? (
        <div id="landing-mobile-menu" className="border-t border-border bg-white px-lg py-lg lg:hidden">
          <nav aria-label="Mobile" className="flex flex-col gap-md">
            {links.map((l) => (
              <a key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-control py-xs text-label-md text-ink">
                {l.label}
              </a>
            ))}
            <div className="flex flex-col gap-sm border-t border-border pt-md">
              <Link to="/login" className={buttonClasses('secondary')}>
                Sign in
              </Link>
              <Link to="/register" className={buttonClasses('primary')}>
                Create customer account
              </Link>
            </div>
          </nav>
        </div>
      ) : null}
    </header>
  );
}
