import { cn } from '../lib/cn';

export type StatusTone = 'green' | 'amber' | 'grey' | 'brick';

const dot: Record<StatusTone, string> = {
  green: 'bg-field',
  amber: 'bg-grain-amber',
  grey: 'bg-ink-subtle',
  brick: 'bg-brick',
};

/** Named statuses used across finance and records. Colours are clearly different. */
export const STATUS_TONES = {
  Paid: 'green',
  'Pending verification': 'amber',
  Unpaid: 'grey',
  Overdue: 'brick',
} as const satisfies Record<string, StatusTone>;

interface StatusDotProps {
  tone?: StatusTone;
  /** Shorthand for a named status: sets tone and label. */
  status?: keyof typeof STATUS_TONES;
  label?: string;
  hollow?: boolean;
  className?: string;
}

const hollowDot: Record<StatusTone, string> = {
  green: 'border-2 border-field bg-transparent',
  amber: 'border-2 border-grain-amber bg-transparent',
  grey: 'border-2 border-ink-subtle bg-transparent',
  brick: 'border-2 border-brick bg-transparent',
};

/** A small coloured dot plus a text label. Colour is never the only signal. */
export function StatusDot({ tone, status, label, hollow = false, className }: StatusDotProps) {
  const resolvedTone: StatusTone = tone ?? (status ? STATUS_TONES[status] : 'grey');
  const text = label ?? status ?? '';
  return (
    <span className={cn('inline-flex items-center gap-sm text-body-md text-ink', className)}>
      <span
        aria-hidden="true"
        className={cn('h-2 w-2 shrink-0 rounded-full', hollow ? hollowDot[resolvedTone] : dot[resolvedTone])}
      />
      {text}
    </span>
  );
}
