import { normalizeKenyanMobilePhone } from '@ziwani/shared';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import { siteConfig } from '../../lib/siteConfig';

const WHATSAPP_PREFILL = 'Hello Ziwani Poultry Farm, I have a question about my order';

export function buildWhatsAppUrl(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const normalized = normalizeKenyanMobilePhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(WHATSAPP_PREFILL)}`;
}

export function CustomerContactBlock() {
  const whatsappUrl = siteConfig.phoneConfigured ? buildWhatsAppUrl(siteConfig.phone) : null;
  const telHref = `tel:${siteConfig.phone.replace(/[\s()-]/g, '')}`;

  return (
    <div className="flex flex-wrap items-center gap-x-lg gap-y-xs text-body-md text-ink">
      {siteConfig.phone ? (
        <a
          href={telHref}
          className="inline-flex min-h-[44px] items-center gap-xs text-pine hover:underline"
        >
          <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{siteConfig.phone}</span>
        </a>
      ) : null}
      {siteConfig.email ? (
        <a
          href={`mailto:${siteConfig.email}`}
          className="inline-flex min-h-[44px] items-center gap-xs text-pine hover:underline"
        >
          <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="break-all">{siteConfig.email}</span>
        </a>
      ) : null}
      {whatsappUrl ? (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center gap-xs font-medium text-pine hover:underline"
        >
          <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Chat on WhatsApp</span>
        </a>
      ) : null}
    </div>
  );
}
