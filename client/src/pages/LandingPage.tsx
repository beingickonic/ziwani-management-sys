import { ROLE_HOME } from '@ziwani/shared';
import { Link, Navigate } from 'react-router-dom';
import { BrandLogo, buttonClasses, StatusDot } from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { BrandPhoto } from '../features/landing/BrandPhoto';
import { FeatureSection } from '../features/landing/FeatureSection';
import { LandingHeader } from '../features/landing/LandingHeader';
import { farmFacts } from '../lib/farmFacts';
import { siteConfig } from '../lib/siteConfig';

const orderingSteps = [
  'Create a customer account. The farm office approves it before first use.',
  'Choose your products and your delivery area.',
  `Pay using ${siteConfig.paymentMethodLabel} and enter the code from your confirmation message.`,
  'The farm checks your payment and confirms your order. It is sent by boda or to your stage, or you collect it at the farm.',
] as const;

export function LandingPage() {
  const { user } = useAuth();
  if (user) {
    return <Navigate to={ROLE_HOME[user.role]} replace />;
  }

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-paper text-ink">
      <LandingHeader />
      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-7xl px-lg py-2xl lg:px-xl lg:py-16">
          <div className="grid grid-cols-1 items-center gap-xl lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col items-start gap-lg lg:col-span-6">
              <h1 className="text-hero-title-mobile text-ink lg:text-hero-title">
                Run the whole poultry farm from one place
              </h1>
              <p className="max-w-prose text-body-lg text-ink-muted">
                Ziwani Management brings daily egg records, feed stock, poultry health, and farm finances together for{' '}
                {siteConfig.farmName} in Meru. Approved customers can also browse products, place orders, and track
                deliveries from the same system.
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
              <BrandPhoto
                name="hero-pasture-houses"
                width={1024}
                height={682}
                eager
                alt="Free-range hens and roosters grazing in front of timber poultry houses at Ziwani Poultry Farm in Meru"
              />
            </div>
          </div>
        </section>

        {/* Farm facts strip */}
        <section className="mx-auto max-w-7xl px-lg pb-2xl lg:px-xl" aria-label="Farm facts">
          <dl className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-panel border border-border bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {farmFacts.map((fact) => (
              <div key={fact.label} className="flex flex-col gap-xs p-lg lg:p-xl">
                <dt className="text-body-md text-ink-muted">{fact.label}</dt>
                <dd className="text-section-title text-ink">{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Feature 1: Records */}
        <FeatureSection
          id="features"
          title="Keep every record in one place"
          intro="Replace paper clipboards and scattered notebooks with one record book that works on a phone in the house and on a computer in the office."
          bullets={[
            'Record daily egg collections by grade and tray size',
            'Track house capacity, flock placements, and population changes',
            'Spot which flock needs attention at a glance',
          ]}
          media={
            <BrandPhoto
              name="records-layer-house"
              width={1024}
              height={1365}
              alt="Brown laying hens in cages beside a full 30-egg tray inside the layer house in Meru"
            />
          }
        />

        {/* Feature 2: Feed, health and money */}
        <FeatureSection
          title="Know your feed, health and money"
          intro="Watch feed stock and vaccination dates, and keep purchases, medicine, and customer payments in one ledger."
          bullets={[
            'Low-stock alerts when feed drops below its reorder level',
            'Vaccination reminders, medication batches, and withdrawal checks',
            'Income and expenses tracked in Kenyan shillings',
          ]}
          mediaFirst
          media={
            <div className="overflow-hidden rounded-panel border border-border bg-white">
              <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-lg py-md">
                <span className="text-section-title text-ink">Example daily checks</span>
                <span className="text-label-sm text-ink-muted">Sample rows</span>
              </div>
              <ul className="divide-y divide-border">
                <li className="px-lg py-lg">
                  <StatusDot tone="amber" label="Layers mash is below its reorder level" />
                </li>
                <li className="px-lg py-lg">
                  <StatusDot tone="brick" label="Newcastle booster schedule due today" />
                </li>
                <li className="px-lg py-lg">
                  <StatusDot tone="green" label="Customer order payment verified" />
                </li>
              </ul>
            </div>
          }
        />

        {/* Feature 3: Sales and delivery */}
        <FeatureSection
          title="Sell and deliver from the same system"
          intro="Approve buyers, confirm egg and broiler orders, and manage farm pickup or local delivery."
          bullets={[
            'Customers register and wait for office approval',
            'Delivery zones cover boda door drops and stage parcels around Meru',
            `Verify ${siteConfig.paymentMethodLabel} payments before dispatch`,
          ]}
          media={
            <BrandPhoto
              name="sales-packing-broilers"
              width={932}
              height={1166}
              has1600={false}
              alt="Gloved farm staff packing dressed broiler chickens into a blue crate for delivery"
            />
          }
        />

        {/* Feature 4: Reports */}
        <FeatureSection
          title="Clear monthly summaries and reports"
          intro="See how production, feed use, and farm profit move over time without rebuilding spreadsheets."
          bullets={[
            'Monthly income, expenses, and profit in Kenyan shillings',
            'Category breakdowns for sales, feed, medication, and labour',
            'Export filtered ledger records to CSV when needed',
          ]}
          mediaFirst
          media={
            <div className="overflow-hidden rounded-panel border border-border bg-white">
              <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-lg py-md">
                <span className="text-section-title text-ink">Monthly overview</span>
                <span className="text-label-sm text-ink-muted">Sample panel</span>
              </div>
              <dl className="divide-y divide-border">
                <div className="flex items-center justify-between px-lg py-md">
                  <dt className="text-body-md text-ink-muted">Egg laying rate</dt>
                  <dd className="text-body-md font-semibold text-ink">Tracked daily per flock</dd>
                </div>
                <div className="flex items-center justify-between px-lg py-md">
                  <dt className="text-body-md text-ink-muted">Feed balance</dt>
                  <dd className="text-body-md font-semibold text-ink">Measured in grams &amp; kg</dd>
                </div>
                <div className="flex items-center justify-between px-lg py-md">
                  <dt className="text-body-md text-ink-muted">Net profit</dt>
                  <dd className="text-body-md font-semibold text-ink">Summarised per month</dd>
                </div>
              </dl>
            </div>
          }
        />

        {/* How ordering works */}
        <section id="how-it-works" className="mx-auto max-w-7xl border-t border-border px-lg py-2xl lg:px-xl">
          <div className="mb-xl max-w-prose">
            <h2 className="text-landing-section-mobile text-ink lg:text-landing-section">How ordering works</h2>
          </div>
          <div className="rounded-panel border border-border bg-white p-lg lg:p-xl">
            <ol className="list-decimal space-y-md pl-lg text-body-lg text-ink">
              {orderingSteps.map((step) => (
                <li key={step} className="pl-xs">
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Customer CTA on pine */}
        <section className="mx-auto max-w-7xl px-lg pb-2xl lg:px-xl">
          <div className="on-pine flex flex-col gap-xl rounded-panel bg-pine p-xl text-white lg:flex-row lg:items-center lg:justify-between lg:p-2xl">
            <div className="max-w-prose">
              <h2 className="text-landing-section-mobile text-white lg:text-landing-section">
                Order eggs and chicken directly from the farm
              </h2>
              <p className="mt-sm text-body-lg text-paper">
                Customer accounts are approved by the farm office before first use.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-md">
              <Link
                to="/register"
                className="inline-flex min-h-[44px] items-center justify-center rounded-control bg-white px-5 py-2 text-label-md font-semibold text-pine hover:bg-paper"
              >
                Create customer account
              </Link>
              <Link
                to="/login"
                className="inline-flex min-h-[44px] items-center justify-center rounded-control border border-paper px-5 py-2 text-label-md font-semibold text-white hover:bg-pine-hover"
              >
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer id="contact" className="on-pine bg-pine text-white">
        <div className="mx-auto max-w-7xl px-lg py-2xl lg:px-xl">
          <div className="grid grid-cols-1 gap-xl border-b border-pine-muted pb-xl md:grid-cols-3">
            <div>
              <div className="py-1">
                <BrandLogo variant="white" height={36} alt="Ziwani Management" />
              </div>
              <p className="mt-sm max-w-xs text-body-md text-paper">
                {siteConfig.farmName}, {siteConfig.location}.
              </p>
            </div>
            <div className="flex flex-col gap-sm">
              <h3 className="text-section-title text-white">Contact</h3>
              <p className="text-body-md text-paper">{siteConfig.location}</p>
              {siteConfig.phone ? <p className="text-body-md text-paper tabular-nums">{siteConfig.phone}</p> : null}
              {siteConfig.email ? <p className="text-body-md text-paper">{siteConfig.email}</p> : null}
            </div>
            <div className="flex flex-col gap-sm">
              <h3 className="text-section-title text-white">Links</h3>
              <a href="#features" className="rounded-control text-body-md text-paper hover:text-white">
                Features
              </a>
              <a href="#how-it-works" className="rounded-control text-body-md text-paper hover:text-white">
                How it works
              </a>
              <Link to="/login" className="rounded-control text-body-md text-paper hover:text-white">
                Sign in
              </Link>
              <Link to="/register" className="rounded-control text-body-md text-paper hover:text-white">
                Create customer account
              </Link>
            </div>
          </div>
          <p className="pt-lg text-body-md text-paper">
            {siteConfig.farmName}, {siteConfig.location}
          </p>
        </div>
      </footer>
    </div>
  );
}
