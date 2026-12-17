import { formatKsh } from '@ziwani/shared';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { siteConfig } from '../../lib/siteConfig';

export function MpesaPaymentInstructions({
  amountMinor,
  subtext,
}: {
  amountMinor?: number;
  subtext?: string;
}) {
  const [copied, setCopied] = useState(false);

  const methodLine =
    siteConfig.paymentType === 'POCHI'
      ? `Method: ${siteConfig.paymentMethodLabel}`
      : siteConfig.paymentType === 'SEND_MONEY'
        ? `Method: M-Pesa Send Money`
        : siteConfig.paymentType === 'TILL'
          ? `Method: Buy Goods Till`
          : `Method: M-Pesa Paybill`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(siteConfig.mpesaNumberRaw);
    } catch {
      // Fallback ignored in environments without clipboard permissions
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  }

  return (
    <div className="rounded-control border border-amber bg-amber-tint p-md text-body-md text-ink">
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div className="flex flex-col gap-xs">
          <p className="font-semibold">{methodLine}</p>
          <p className="text-body-md">
            Number: <span className="font-mono font-bold">{siteConfig.mpesaNumberDisplay}</span>
          </p>
          <p className="text-body-md">
            Business name: <span className="font-semibold">{siteConfig.mpesaAccountName}</span>
          </p>
          {amountMinor !== undefined ? (
            <p className="text-body-md">
              Exact amount: <span className="font-bold tabular-nums text-pine">{formatKsh(amountMinor)}</span>
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-[44px] items-center gap-xs rounded-control border border-border bg-white px-3 py-2 text-label-md font-semibold text-ink hover:bg-surface-subtle"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4 text-field" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-pine" aria-hidden="true" />
              <span>Copy number</span>
            </>
          )}
        </button>
      </div>
      <p className="mt-sm text-body-sm font-medium text-ink">
        Check that the name shown by M-Pesa matches before you enter your PIN.
      </p>
      {subtext ? <p className="mt-xs text-body-sm text-ink-muted">{subtext}</p> : null}
    </div>
  );
}
