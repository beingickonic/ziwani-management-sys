import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Mobile: show as the row heading instead of a label and value pair. */
  primary?: boolean;
  /** Mobile: hide this column in the stacked row. */
  hideOnMobile?: boolean;
  /** Responsive: hide this column on viewports below 1024px (lg). */
  hideBelowLg?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  caption: string;
  empty?: ReactNode;
}

/** Full-width table from 768px up. Below that, each row becomes a stacked list item. */
export function DataTable<T>({ columns, rows, rowKey, caption, empty }: DataTableProps<T>) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  const primary = columns.find((c) => c.primary);
  const rest = columns.filter((c) => !c.primary && !c.hideOnMobile && !c.hideBelowLg);

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-border bg-surface-subtle">
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn(
                    'px-lg py-sm text-table-header text-ink-muted',
                    c.align === 'right' ? 'text-right' : 'text-left',
                    c.hideBelowLg && 'hidden lg:table-cell',
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-b border-border last:border-b-0">
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn(
                      'px-lg py-md text-table-cell text-ink tabular-nums',
                      c.align === 'right' ? 'text-right' : 'text-left',
                      c.hideBelowLg && 'hidden lg:table-cell',
                    )}
                  >
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border md:hidden" aria-label={caption}>
        {rows.map((row) => (
          <li key={rowKey(row)} className="flex flex-col gap-sm px-lg py-md">
            {primary ? <div className="min-w-0 break-words text-body-medium text-ink">{primary.render(row)}</div> : null}
            <dl className="grid grid-cols-2 gap-x-md gap-y-xs">
              {rest.map((c) => (
                <div key={c.key} className="contents">
                  <dt className="text-label-sm text-ink-muted">{c.header}</dt>
                  <dd className="min-w-0 break-words text-right text-table-cell text-ink tabular-nums">{c.render(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
