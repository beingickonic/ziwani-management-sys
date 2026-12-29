import { ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { siteConfig } from '../../lib/siteConfig';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'how-to-pay',
    question: 'How do I pay for my order?',
    answer: `After placing your order, pay using ${siteConfig.paymentMethodLabel} to ${siteConfig.mpesaNumberDisplay} (${siteConfig.mpesaAccountName}), then enter your M-Pesa transaction code on your order page.`,
  },
  {
    id: 'after-payment-code',
    question: 'What happens after I submit a payment code?',
    answer:
      'Your payment code is recorded as pending verification. The farm office checks the transfer manually and updates your order payment status once confirmed.',
  },
  {
    id: 'when-confirmed',
    question: 'When is my order confirmed?',
    answer:
      'Your order is confirmed once the farm office verifies your payment (or immediately if your account is approved for cash on delivery where available).',
  },
  {
    id: 'cancel-order',
    question: 'Can I cancel my order?',
    answer:
      'You can cancel online only while your order is waiting for payment (unpaid) and before a payment code has been reported or verified. Once a payment is reported or verified, or the farm has confirmed or started preparing your order, please contact the farm office to request cancellation.',
  },
  {
    id: 'delivery-areas',
    question: 'Where do you deliver and what are the fees?',
    answer:
      'Active delivery zones and their fees are listed on your Home page and during checkout. Farm pickup is also available if you prefer to collect directly from the farm.',
  },
  {
    id: 'parcel-collection',
    question: 'How are parcels sent to a stage collected?',
    answer:
      'For parcel zones, the farm hands your order to the carrier for your selected stage and updates your order status. Collect your parcel at the stage using the details shown on your order page.',
  },
  {
    id: 'transport-fee',
    question: 'Who pays the transport fee?',
    answer:
      'Each delivery zone description explains whether the fee covers boda delivery to the door or parcel handover to a stage, and whether any extra carrier fee is paid on collection.',
  },
];

export function CustomerFaq() {
  const baseId = useId();
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="divide-y divide-border rounded-panel border border-border bg-white">
      {FAQ_ITEMS.map((item) => {
        const isOpen = openId === item.id;
        const buttonId = `${baseId}-btn-${item.id}`;
        const panelId = `${baseId}-panel-${item.id}`;
        return (
          <div key={item.id}>
            <button
              id={buttonId}
              type="button"
              aria-expanded={isOpen}
              aria-controls={panelId}
              onClick={() => setOpenId(isOpen ? null : item.id)}
              className="flex min-h-[48px] w-full items-center justify-between gap-md px-lg py-md text-left text-body-medium text-ink transition-colors hover:bg-surface-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pine"
            >
              <span>{item.question}</span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${isOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {isOpen ? (
              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                className="border-t border-border bg-paper px-lg py-md text-body-md text-ink-muted"
              >
                {item.answer}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
