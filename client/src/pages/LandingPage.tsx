import { Link } from 'react-router-dom';
import { buttonClasses, StatusDot } from '../components';
import { FeatureSection } from '../features/landing/FeatureSection';
import { LandingHeader } from '../features/landing/LandingHeader';
import { PhotoPlaceholder } from '../features/landing/PhotoPlaceholder';
import { siteConfig } from '../lib/siteConfig';

const audiences = [
  { title: 'Farm managers', text: 'Check the daily house board, approve new customer accounts, and review income against feed costs.' },
  { title: 'Poultry house staff', text: 'Record eggs, feed used and mortality from a phone inside the house.' },
  { title: 'Delivery drivers', text: 'See assigned deliveries, confirm items handed over, and mark deliveries complete.' },
  { title: 'Farm customers', text: 'Create an account, wait for approval, then order eggs, broilers or manure from the farm.' },
];

export function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <LandingHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-7xl px-lg py-2xl lg:px-xl lg:py-16">
          <div className="grid grid-cols-1 items-center gap-xl lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col items-start gap-lg lg:col-span-6">
              <h1 className="text-hero-title-mobile text-ink lg:text-hero-title">Run the whole poultry farm from one place</h1>
              <p className="max-w-prose text-body-lg text-ink-muted">
                Ziwani Management is the record book for {siteConfig.farmName} in Meru. It is being built in phases: sign-in and customer registration
                are ready, and the farm modules follow.
              </p>
              <div className="flex flex-wrap items-center gap-md">
                <Link to="/login" className={buttonClasses('primary', 'px-5')}>
                  Staff sign in
                </Link>
                <Link to="/register" className={buttonClasses('secondary', 'px-5')}>
                  Order from the farm
                </Link>
              </div>
            </div>
            <div className="lg:col-span-6">
              <PhotoPlaceholder caption="Poultry house, Meru" />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-lg pb-2xl lg:px-xl" aria-label="Farm facts">
          <dl className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-panel border border-border bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {[
              ['Products', 'Eggs, broilers, manure'],
              ['Location', siteConfig.location],
              ['Accounts for', 'Staff, drivers, customers'],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-xs p-lg lg:p-xl">
                <dt className="text-body-md text-ink-muted">{k}</dt>
                <dd className="text-section-title text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <FeatureSection
          id="features"
          title="Keep every record in one place"
          intro="Replace paper clipboards and scattered notebooks with one record book that works on a phone in the house and on a computer in the office."
          bullets={['Record eggs, mortality and weights per flock', 'See each house on one board', 'Know which flock needs attention']}
          media={<PhotoPlaceholder caption="Staff recording eggs" />}
        />

        <FeatureSection
          title="Know your feed, health and money"
          intro="Watch feed stock and vaccination dates, and keep purchases, medicine and payments in one ledger."
          bullets={['Low-stock alerts when feed drops below its reorder level', 'Vaccination reminders and medicine expiry tracking', 'Income and expenses kept in one ledger']}
          mediaFirst
          media={
            <div className="overflow-hidden rounded-panel border border-border bg-white">
              <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-lg py-md">
                <span className="text-section-title text-ink">Example daily checks</span>
                <span className="text-label-sm text-ink-muted">Example only</span>
              </div>
              <ul className="divide-y divide-border">
                <li className="px-lg py-lg"><StatusDot tone="amber" label="A feed item is below its reorder level" /></li>
                <li className="px-lg py-lg"><StatusDot tone="brick" label="A vaccination is due today" /></li>
                <li className="px-lg py-lg"><StatusDot tone="green" label="An order is paid" /></li>
              </ul>
            </div>
          }
        />

        <FeatureSection
          title="Sell and deliver from the same system"
          intro="Approve buyers, confirm egg and broiler orders, and give drivers clear delivery lists."
          bullets={['Customers register and wait for approval', 'Assign drivers to deliveries', 'Record customer payments against orders']}
          media={<PhotoPlaceholder caption="Delivery vehicle" />}
        />

        <section id="who-uses-it" className="mx-auto max-w-7xl border-t border-border px-lg py-2xl lg:px-xl">
          <div className="mb-xl max-w-prose">
            <h2 className="text-landing-section-mobile text-ink lg:text-landing-section">Who uses it</h2>
            <p className="mt-sm text-body-lg text-ink-muted">Each person on the farm and every approved buyer sees only what they need for their job.</p>
          </div>
          <div className="grid grid-cols-1 items-stretch gap-lg md:grid-cols-2 lg:grid-cols-4">
            {audiences.map((a) => (
              <div key={a.title} className="flex h-full flex-col gap-sm rounded-panel border border-border bg-white p-lg">
                <h3 className="text-section-title text-ink">{a.title}</h3>
                <p className="text-body-md text-ink-muted">{a.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-lg pb-2xl lg:px-xl">
          <div className="flex flex-col gap-xl rounded-panel border border-border bg-white p-xl lg:flex-row lg:items-center lg:justify-between lg:p-2xl">
            <div className="max-w-prose">
              <h2 className="text-landing-section-mobile text-ink lg:text-landing-section">Ready to open the farm record book</h2>
              <p className="mt-sm text-body-lg text-ink-muted">Staff can sign in. Customers can register and will be approved by an administrator.</p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-md">
              <Link to="/login" className={buttonClasses('primary', 'px-5')}>Staff sign in</Link>
              <Link to="/register" className={buttonClasses('secondary', 'px-5')}>Create customer account</Link>
            </div>
          </div>
        </section>
      </main>

      <footer id="contact" className="on-pine bg-pine text-white">
        <div className="mx-auto max-w-7xl px-lg py-2xl lg:px-xl">
          <div className="grid grid-cols-1 gap-xl border-b border-pine-muted pb-xl md:grid-cols-3">
            <div>
              <p className="text-section-title">Ziwani Management</p>
              <p className="mt-sm max-w-xs text-body-md text-paper">{siteConfig.farmName}, {siteConfig.location}.</p>
            </div>
            <div className="flex flex-col gap-sm">
              <h3 className="text-section-title">Contact</h3>
              <p className="text-body-md text-paper">{siteConfig.location}</p>
              {siteConfig.phone ? <p className="text-body-md text-paper tabular-nums">{siteConfig.phone}</p> : null}
              {siteConfig.email ? <p className="text-body-md text-paper">{siteConfig.email}</p> : null}
              {!siteConfig.phone && !siteConfig.email ? <p className="text-body-md text-paper">Contact details will be added before launch.</p> : null}
            </div>
            <div className="flex flex-col gap-sm">
              <h3 className="text-section-title">Links</h3>
              <a href="#features" className="rounded-control text-body-md text-paper hover:text-white">Features</a>
              <a href="#who-uses-it" className="rounded-control text-body-md text-paper hover:text-white">Who uses it</a>
              <Link to="/login" className="rounded-control text-body-md text-paper hover:text-white">Sign in</Link>
              <Link to="/register" className="rounded-control text-body-md text-paper hover:text-white">Create customer account</Link>
            </div>
          </div>
          <p className="pt-lg text-body-md text-paper">{siteConfig.farmName}, {siteConfig.location}</p>
        </div>
      </footer>
    </div>
  );
}
