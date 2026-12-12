import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { StatusDot } from '../../components';

interface FeatureSectionProps {
  id?: string;
  title: string;
  intro: string;
  bullets: string[];
  media: ReactNode;
  /** Put the media first on desktop. */
  mediaFirst?: boolean;
}

export function FeatureSection({ id, title, intro, bullets, media, mediaFirst }: FeatureSectionProps) {
  return (
    <section id={id} className="mx-auto max-w-7xl border-t border-border px-lg py-2xl lg:px-xl">
      <div className="grid grid-cols-1 items-center gap-xl lg:grid-cols-12 lg:gap-12">
        <div className={cn('flex flex-col gap-lg lg:col-span-6', mediaFirst && 'lg:order-2')}>
          <StatusDot tone="amber" label="Planned: arrives in a later phase" className="text-label-sm text-ink-muted" />
          <h2 className="text-landing-section-mobile text-ink lg:text-landing-section">{title}</h2>
          <p className="max-w-prose text-body-lg text-ink-muted">{intro}</p>
          <ul className="flex flex-col gap-md">
            {bullets.map((b) => (
              <li key={b} className="flex items-center gap-md text-body-lg text-ink">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-field" />
                {b}
              </li>
            ))}
          </ul>
        </div>
        <div className={cn('lg:col-span-6', mediaFirst && 'lg:order-1')}>{media}</div>
      </div>
    </section>
  );
}
