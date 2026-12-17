import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '../../components';
import { siteConfig } from '../../lib/siteConfig';

/**
 * Centred farm-office auth shell:
 * - Paper background, vertically & horizontally centred 420px column.
 * - Two decorative 45-degree rotated squares (pine 6%, field 10%) hidden below 640px.
 * - Colour logo (48px) centred above a crisp white card, with links below and farm footer.
 */
export function AuthShell({
  title,
  subtitle,
  belowCard,
  children,
}: {
  title: string;
  subtitle?: string;
  belowCard?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen w-full flex-col items-center justify-between overflow-hidden bg-paper px-4 py-8">
      {/* Decorative geometric background squares (hidden below 640px, non-interactive) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -left-32 -top-32 hidden h-80 w-80 rotate-45 bg-pine/[0.06] sm:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-36 -right-36 hidden h-96 w-96 rotate-45 bg-field/[0.10] sm:block"
      />

      <div aria-hidden="true" className="hidden sm:block" />

      <main className="relative z-10 flex w-full max-w-[420px] flex-col items-center">
        <div className="mb-6 flex justify-center">
          <Link to="/" className="inline-block rounded-control">
            <BrandLogo variant="color" height={48} alt="Ziwani Management" />
          </Link>
        </div>

        <div className="animate-auth-fade w-full rounded-[8px] border border-border bg-white p-6 sm:p-8">
          <h1 className="text-[24px] font-semibold leading-tight text-ink">{title}</h1>
          {subtitle ? <p className="mt-xs text-body-md text-ink-muted">{subtitle}</p> : null}

          <div className="mt-lg">{children}</div>
        </div>

        {belowCard ? (
          <div className="mt-lg flex w-full flex-col items-center gap-sm text-center text-body-sm text-ink-muted">
            {belowCard}
          </div>
        ) : null}
      </main>

      <footer className="relative z-10 mt-xl pt-md text-center text-label-sm text-ink-muted">
        {siteConfig.farmName}, {siteConfig.location}
      </footer>
    </div>
  );
}
