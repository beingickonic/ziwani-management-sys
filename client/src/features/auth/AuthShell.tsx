import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { siteConfig } from '../../lib/siteConfig';

/** Split layout: pine panel left (header strip on phones), form right. */
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-2">
      <aside className="on-pine bg-pine px-lg py-lg text-white lg:flex lg:flex-col lg:justify-center lg:px-16 lg:py-2xl">
        <Link to="/" className="inline-block rounded-control text-section-title lg:text-hero-title-mobile">
          {siteConfig.farmName}
        </Link>
        <p className="mt-xs text-body-md text-paper lg:mt-md lg:text-body-lg">
          {siteConfig.location}. Farm records, feed, health and money in one place.
        </p>
      </aside>
      <main className="flex items-start justify-center px-lg py-xl lg:items-center lg:py-2xl">
        <div className="w-full max-w-sm">
          <h1 className="mb-xl text-page-title-mobile text-ink lg:text-page-title">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
