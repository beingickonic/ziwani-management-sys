import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { siteConfig } from '../../lib/siteConfig';

export function MpesaPaymentInstructions({ subtext }: { subtext?: string }) {
  const [copied, setCopied] = useState(false);

  const instructionLine =
    siteConfig.paymentType === 'SEND_MONEY'
      ? `Send money to ${siteConfig.mpesaNumberDisplay} (${siteConfig.mpesaAccountName})`
      : siteConfig.paymentType === 'TILL'
        ? `Buy Goods Till ${siteConfig.mpesaNumberDisplay} (${siteConfig.mpesaAccountName})`
        : `Paybill ${siteConfig.mpesaNumberDisplay} (${siteConfig.mpesaAccountName})`;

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
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <p className="font-semibold">{instructionLine}</p>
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
      <p className="mt-xs text-body-sm text-ink-muted">
        {subtext ?? 'After paying, enter the M-Pesa code from your confirmation message below.'}
      </p>
    </div>
  );
}
