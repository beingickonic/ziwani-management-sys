import { niceTicks } from './chartUtils';
import { useElementWidth } from './useElementWidth';

export interface LinePoint {
  label: string;
  value: number;
}

interface LineChartProps {
  data: LinePoint[];
  ariaLabel: string;
  height?: number;
  formatValue?: (value: number) => string;
}

const MARGIN = { top: 12, right: 20, bottom: 28, left: 44 };

/** Simple SVG line chart. Flat style: one pine line, light grid, no fills or gradients. */
export function LineChart({ data, ariaLabel, height = 220, formatValue = (v) => String(v) }: LineChartProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const innerW = Math.max(width - MARGIN.left - MARGIN.right, 10);
  const innerH = height - MARGIN.top - MARGIN.bottom;
  const { max, ticks } = niceTicks(Math.max(0, ...data.map((d) => d.value)));

  const x = (i: number) => MARGIN.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => MARGIN.top + innerH - (v / max) * innerH;
  const path = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(' ');
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 56))));

  return (
    <div ref={ref} className="w-full">
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block max-w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} stroke="#D8D6CC" strokeWidth={1} />
            <text x={MARGIN.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="#5F6D66" className="tabular-nums">
              {formatValue(t)}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="#1F4D3A" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {data.map((d, i) => (
          <g key={`${d.label}-${i}`}>
            <circle cx={x(i)} cy={y(d.value)} r={3} fill="#1F4D3A">
              <title>{`${d.label}: ${formatValue(d.value)}`}</title>
            </circle>
            {i === data.length - 1 || (i % labelEvery === 0 && (labelEvery === 1 || i < data.length - 2)) ? (
              <text x={x(i)} y={height - 8} textAnchor="middle" fontSize={12} fill="#5F6D66">
                {d.label}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </div>
  );
}
