import { Minus, Plus } from 'lucide-react';

interface QuantityStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
}

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max = 99,
  disabled = false,
  label = 'Quantity',
}: QuantityStepperProps) {
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.floor(n)));

  return (
    <div className="inline-flex items-center rounded-control border border-border bg-white" aria-label={label}>
      <button
        type="button"
        disabled={disabled || value <= min}
        onClick={() => onChange(clamp(value - 1))}
        aria-label={`Decrease ${label.toLowerCase()}`}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center border-r border-border text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        aria-label={label}
        value={value}
        onChange={(e) => {
          const parsed = Number.parseInt(e.target.value, 10);
          if (!Number.isNaN(parsed)) {
            onChange(clamp(parsed));
          }
        }}
        className="min-h-[44px] w-14 bg-transparent text-center text-body-md font-semibold tabular-nums text-ink focus:outline-none disabled:opacity-50"
      />
      <button
        type="button"
        disabled={disabled || value >= max}
        onClick={() => onChange(clamp(value + 1))}
        aria-label={`Increase ${label.toLowerCase()}`}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center border-l border-border text-ink transition-colors hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
