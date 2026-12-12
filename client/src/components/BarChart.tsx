import { niceTicks } from './chartUtils';
import { useElementWidth } from './useElementWidth';

export interface BarSeries {
  name: string;
  color: string;
}

export interface BarGroup {
  label: string;
  /** One value per series, in the same order as `series`. */
  values: number[];
}

interface BarChartProps {
  series: BarSeries[];
  data: BarGroup[];
  ariaLabel: string;
  height?: number;
  formatValue?: (value: number) => string;
}

const MARGIN = { top: 12, right: 12, bottom: 28, left: 62 };

/** Simple grouped SVG bar chart with a text legend. */
export function BarChart({ series, data, ariaLabel, height = 220, formatValue = (v) => String(v) }: BarChartProps) {
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const innerW = Math.max(width - MARGIN.left - MARGIN.right, 10);
  const innerH = height - MARGIN.top - MARGIN.bottom;
  const { max, ticks } = niceTicks(Math.max(0, ...data.flatMap((d) => d.values)));
  const groupW = innerW / Math.max(data.length, 1);
  const barW = Math.min(24, (groupW * 0.7) / Math.max(series.length, 1));
  const y = (v: number) => MARGIN.top + innerH - (v / max) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 48))));

  return (
    <div ref={ref} className="w-full">
      <ul className="mb-sm flex flex-wrap gap-lg text-label-sm text-ink-muted">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-xs">
            <span aria-hidden="true" className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
      <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block max-w-full">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(t)} y2={y(t)} stroke="#D8D6CC" strokeWidth={1} />
            <text x={MARGIN.left - 8} y={y(t) + 4} textAnchor="end" fontSize={12} fill="#5F6D66" className="tabular-nums">
              {formatValue(t)}
            </text>
          </g>
        ))}
        {data.map((d, gi) => {
          const groupX = MARGIN.left + gi * groupW + groupW / 2;
          const startX = groupX - (barW * series.length) / 2;
          return (
            <g key={`${d.label}-${gi}`}>
              {d.values.map((v, si) => {
                const s = series[si];
                if (!s) return null;
                const top = y(v);
                return (
                  <rect key={s.name} x={startX + si * barW} y={top} width={barW - 2} height={MARGIN.top + innerH - top} fill={s.color} rx={2}>
                    <title>{`${d.label}, ${s.name}: ${formatValue(v)}`}</title>
                  </rect>
                );
              })}
              {gi === data.length - 1 || (gi % labelEvery === 0 && (labelEvery === 1 || gi < data.length - 2)) ? (
                <text x={groupX} y={height - 8} textAnchor="middle" fontSize={12} fill="#5F6D66">
                  {d.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
