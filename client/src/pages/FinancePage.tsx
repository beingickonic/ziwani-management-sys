import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatKsh,
  kshInputToMinor,
  type FinanceCategoryRecord,
  type FinanceEntryRecord,
  type FinanceEntryType,
  type FinanceSourceType,
} from '@ziwani/shared';
import { AlertTriangle, Download, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  DataTable,
  EmptyState,
  Modal,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
} from '../components';
import { downloadFinanceCsv } from '../lib/financeCsv';
import { ApiError } from '../lib/api';
import { financeService } from '../services/finance';

function currentNairobiMonth(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

function currentNairobiDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function monthRange(monthStr: string): { from: string; to: string; year: number; monthNum: number } {
  const [yStr = '2026', mStr = '01'] = monthStr.split('-');
  const year = Number(yStr);
  const monthNum = Number(mStr);
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return {
    from: `${yStr}-${mStr}-01`,
    to: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
    year,
    monthNum,
  };
}

function shortMonthLabel(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  return new Intl.DateTimeFormat('en-KE', { month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

export function FinancePage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [selectedMonth, setSelectedMonth] = useState(currentNairobiMonth);
  const [typeFilter, setTypeFilter] = useState<'' | FinanceEntryType>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'MANUAL' | FinanceSourceType>('ALL');
  const [page, setPage] = useState(1);

  // Drawer state (Add income / Add expense / Edit manual entry)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerType, setDrawerType] = useState<FinanceEntryType>('INCOME');
  const [editingEntry, setEditingEntry] = useState<FinanceEntryRecord | null>(null);
  const [formDate, setFormDate] = useState(currentNairobiDate);
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formAmountKsh, setFormAmountKsh] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Void modal
  const [voidTarget, setVoidTarget] = useState<FinanceEntryRecord | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState<string | null>(null);

  const range = useMemo(() => monthRange(selectedMonth), [selectedMonth]);

  const categoriesQuery = useQuery({
    queryKey: ['finance-categories'],
    queryFn: () => financeService.listCategories(),
  });

  const summaryQuery = useQuery({
    queryKey: ['finance-summary', range.from, range.to, range.year],
    queryFn: () => financeService.getSummary({ from: range.from, to: range.to, year: range.year }),
  });

  const entriesQuery = useQuery({
    queryKey: ['finance-entries', range.from, range.to, typeFilter, categoryFilter, sourceFilter, page],
    queryFn: () =>
      financeService.listEntries({
        from: range.from,
        to: range.to,
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(categoryFilter ? { categoryId: Number(categoryFilter) } : {}),
        source: sourceFilter,
        includeVoided: true,
        page,
        pageSize: 50,
      }),
  });

  const categories = categoriesQuery.data ?? [];

  const drawerCategories = useMemo(
    () =>
      categories.filter(
        (c: FinanceCategoryRecord) =>
          c.type === drawerType && (c.isActive || (editingEntry && c.id === editingEntry.categoryId)),
      ),
    [categories, drawerType, editingEntry],
  );

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const invalidateFinance = () => {
    void queryClient.invalidateQueries({ queryKey: ['finance-entries'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-categories'] });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const amountMinor = kshInputToMinor(formAmountKsh);
      if (amountMinor <= 0) throw new Error('Amount must be greater than 0.');
      const catId = Number(formCategoryId);
      if (!Number.isInteger(catId) || catId <= 0) throw new Error('Choose a category.');
      if (formDescription.trim().length < 2) throw new Error('Enter a description (at least 2 characters).');

      if (editingEntry) {
        return financeService.updateEntry(editingEntry.id, {
          entryDate: formDate,
          categoryId: catId,
          amountMinor,
          description: formDescription.trim(),
        });
      }
      return financeService.createEntry({
        entryDate: formDate,
        type: drawerType,
        categoryId: catId,
        amountMinor,
        description: formDescription.trim(),
      });
    },
    onSuccess: () => {
      setFormError(null);
      setDrawerOpen(false);
      setEditingEntry(null);
      invalidateFinance();
      toast.show(editingEntry ? 'Finance entry updated' : 'Finance entry recorded');
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not save entry.';
      setFormError(msg);
    },
  });

  const voidMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => financeService.voidEntry(id, { reason }),
    onSuccess: () => {
      setVoidError(null);
      setVoidTarget(null);
      setVoidReason('');
      invalidateFinance();
      toast.show('Finance entry voided');
    },
    onError: (err) => {
      setVoidError(err instanceof ApiError ? err.message : 'Could not void entry.');
    },
  });

  const openCreateDrawer = (type: FinanceEntryType) => {
    const firstCat = categories.find((c) => c.type === type && c.isActive);
    setEditingEntry(null);
    setDrawerType(type);
    setFormDate(currentNairobiDate());
    setFormCategoryId(firstCat ? String(firstCat.id) : '');
    setFormAmountKsh('');
    setFormDescription('');
    setFormError(null);
    setDrawerOpen(true);
  };

  const openEditDrawer = (entry: FinanceEntryRecord) => {
    setEditingEntry(entry);
    setDrawerType(entry.type);
    setFormDate(entry.nairobiDate);
    setFormCategoryId(String(entry.categoryId));
    setFormAmountKsh((entry.amountMinor / 100).toFixed(entry.amountMinor % 100 === 0 ? 0 : 2));
    setFormDescription(entry.description);
    setFormError(null);
    setDrawerOpen(true);
  };

  const handleDrawerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) {
      setFormError('Choose a valid date.');
      return;
    }
    let parsedMinor = 0;
    try {
      parsedMinor = kshInputToMinor(formAmountKsh);
    } catch {
      setFormError('Enter a valid amount in KSh.');
      return;
    }
    if (parsedMinor <= 0) {
      setFormError('Amount must be greater than 0.');
      return;
    }
    if (!formCategoryId) {
      setFormError('Choose a category.');
      return;
    }
    if (formDescription.trim().length < 2) {
      setFormError('Enter a description (at least 2 characters).');
      return;
    }
    saveMutation.mutate();
  };

  const sixMonthWindow = useMemo(() => {
    const all = summaryQuery.data?.monthlyByYear ?? [];
    if (all.length === 0) return [];
    const endIdx = Math.min(all.length, Math.max(6, range.monthNum));
    return all.slice(Math.max(0, endIdx - 6), endIdx);
  }, [summaryQuery.data, range.monthNum]);

  const maxBarMinor = useMemo(() => {
    let m = 0;
    for (const item of sixMonthWindow) {
      m = Math.max(m, item.incomeMinor, item.expenseMinor);
    }
    return m;
  }, [sixMonthWindow]);

  const entries = entriesQuery.data?.items ?? [];

  const columns: Column<FinanceEntryRecord>[] = [
    { key: 'date', header: 'Date', primary: true, render: (e) => e.nairobiDate },
    {
      key: 'type',
      header: 'Type',
      render: (e) => (
        <StatusDot tone={e.type === 'INCOME' ? 'green' : 'amber'} label={e.type === 'INCOME' ? 'Income' : 'Expense'} />
      ),
    },
    { key: 'category', header: 'Category', render: (e) => e.categoryName },
    {
      key: 'description',
      header: 'Description',
      render: (e) => (
        <div className="flex flex-col gap-xs">
          <span>{e.description}</span>
          {e.orderCancelledRefundArranged ? (
            <span className="inline-flex w-fit items-center gap-xs rounded-control border border-amber bg-amber-tint px-sm py-xs text-label-sm font-medium text-ink">
              <AlertTriangle className="h-3.5 w-3.5 text-grain-amber" aria-hidden="true" />
              Order cancelled, refund arranged
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (e) => <span className="font-semibold tabular-nums">{formatKsh(e.amountMinor)}</span>,
    },
    {
      key: 'source',
      header: 'Source',
      render: (e) =>
        e.sourceType === 'ORDER_PAYMENT'
          ? 'Order payment'
          : e.sourceType === 'SUPPLIER_PAYMENT'
            ? 'Supplier payment'
            : 'Manual',
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) =>
        e.voidedAt ? (
          <StatusDot tone="brick" label="Voided" />
        ) : (
          <StatusDot tone="green" label="Active" />
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (e) =>
        e.voidedAt ? (
          <span className="text-label-sm text-ink-muted">Voided</span>
        ) : e.sourceType === 'SUPPLIER_PAYMENT' ? (
          <span className="text-label-sm text-ink-muted">Void it from the supplier&apos;s Payments tab.</span>
        ) : e.sourceType === 'ORDER_PAYMENT' ? (
          <span className="text-label-sm text-ink-muted">Manage from the order.</span>
        ) : (
          <div className="flex flex-wrap justify-end gap-xs">
            <Button variant="secondary" onClick={() => openEditDrawer(e)}>
              Edit
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setVoidTarget(e);
                setVoidReason('');
                setVoidError(null);
              }}
            >
              Void
            </Button>
          </div>
        ),
    },
  ];

  const summary = summaryQuery.data;

  return (
    <div className="flex flex-col gap-lg overflow-x-hidden">
      <PageHeader
        description="Track farm income, manual expenses, verified order payments, and monthly profit."
        actions={
          <div className="flex flex-wrap items-center gap-sm">
            <label className="flex items-center gap-xs text-label-md text-ink">
              <span>Month</span>
              <input
                type="month"
                aria-label="Month"
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setPage(1);
                }}
                className="min-h-[40px] rounded-control border border-border-strong bg-white px-3 py-1.5 text-body-md text-ink"
              />
            </label>
            <Button onClick={() => openCreateDrawer('INCOME')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add income
            </Button>
            <Button variant="secondary" onClick={() => openCreateDrawer('EXPENSE')}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add expense
            </Button>
            <Button
              variant="secondary"
              disabled={entries.length === 0}
              onClick={() => downloadFinanceCsv(entries, `ziwani-finance-${selectedMonth}.csv`)}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
          </div>
        }
      />

      {/* Flat summary strip */}
      <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
        <div className="rounded-panel border border-border bg-white p-md">
          <p className="text-label-sm text-ink-muted">Income</p>
          <p className="mt-xs text-section-title font-bold tabular-nums text-ink">
            {summary ? formatKsh(summary.totalIncomeMinor) : '—'}
          </p>
        </div>
        <div className="rounded-panel border border-border bg-white p-md">
          <p className="text-label-sm text-ink-muted">Expenses</p>
          <p className="mt-xs text-section-title font-bold tabular-nums text-ink">
            {summary ? formatKsh(summary.totalExpenseMinor) : '—'}
          </p>
        </div>
        <div className="rounded-panel border border-border bg-white p-md">
          <p className="text-label-sm text-ink-muted">Profit</p>
          <p className="mt-xs text-section-title font-bold tabular-nums text-ink">
            {summary ? formatKsh(summary.netProfitMinor) : '—'}
          </p>
        </div>
      </div>

      {/* Category breakdown + 6-month chart */}
      <div className="grid grid-cols-1 gap-lg lg:grid-cols-2">
        <Panel title="Category breakdown" className="p-lg">
          {!summary || summary.byCategory.length === 0 ? (
            <EmptyState
              title="No entries for this month"
              description="Use Add income or Add expense above to record your first transaction for this period."
            />
          ) : (
            <ul className="divide-y divide-border">
              {summary.byCategory.map((c) => (
                <li key={c.categoryId} className="flex items-center justify-between gap-md py-sm first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-body-md font-medium text-ink">{c.categoryName}</p>
                    <p className="text-label-sm text-ink-muted">
                      {c.type === 'INCOME' ? 'Income' : 'Expense'} · {c.entryCount} entries
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums text-ink">{formatKsh(c.totalMinor)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="6-month income vs expenses" className="p-lg">
          {maxBarMinor === 0 ? (
            <EmptyState
              title="No 6-month activity yet"
              description="Income and expense totals will appear here once transactions are recorded."
            />
          ) : (
            <div className="flex flex-col gap-md">
              <div className="flex items-center gap-md text-label-sm text-ink-muted">
                <span className="inline-flex items-center gap-xs">
                  <span className="h-2.5 w-2.5 rounded-sm bg-pine" /> Income
                </span>
                <span className="inline-flex items-center gap-xs">
                  <span className="h-2.5 w-2.5 rounded-sm bg-grain-amber" /> Expenses
                </span>
              </div>
              <div className="grid grid-cols-6 items-end gap-sm pt-md">
                {sixMonthWindow.map((m) => {
                  const incPct = Math.round((m.incomeMinor / maxBarMinor) * 100);
                  const expPct = Math.round((m.expenseMinor / maxBarMinor) * 100);
                  return (
                    <div key={m.month} className="flex flex-col items-center gap-xs">
                      <div className="flex h-32 w-full items-end justify-center gap-1">
                        <div
                          title={`Income: ${formatKsh(m.incomeMinor)}`}
                          className="w-3 rounded-t bg-pine"
                          style={{ height: `${Math.max(incPct, m.incomeMinor > 0 ? 4 : 0)}%` }}
                        />
                        <div
                          title={`Expenses: ${formatKsh(m.expenseMinor)}`}
                          className="w-3 rounded-t bg-grain-amber"
                          style={{ height: `${Math.max(expPct, m.expenseMinor > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                      <span className="text-label-sm text-ink-muted">{shortMonthLabel(m.month)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* Entries table */}
      <Panel title="Finance entries">
        <div className="grid grid-cols-1 gap-md border-b border-border bg-surface-subtle p-lg sm:grid-cols-3">
          <SelectField
            label="Type"
            value={typeFilter}
            options={[
              { value: '', label: 'All types' },
              { value: 'INCOME', label: 'Income' },
              { value: 'EXPENSE', label: 'Expense' },
            ]}
            onChange={(e) => {
              setTypeFilter(e.target.value as '' | FinanceEntryType);
              setPage(1);
            }}
          />
          <SelectField
            label="Category"
            value={categoryFilter}
            options={[
              { value: '', label: 'All categories' },
              ...categories.map((c) => ({ value: String(c.id), label: c.name })),
            ]}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Source"
            value={sourceFilter}
            options={[
              { value: 'ALL', label: 'All sources' },
              { value: 'MANUAL', label: 'Manual' },
              { value: 'ORDER_PAYMENT', label: 'Order payment' },
              { value: 'SUPPLIER_PAYMENT', label: 'Supplier payment' },
            ]}
            onChange={(e) => {
              setSourceFilter(e.target.value as 'ALL' | 'MANUAL' | FinanceSourceType);
              setPage(1);
            }}
          />
        </div>

        {entriesQuery.isLoading ? (
          <p className="p-lg text-body-md text-ink-muted" role="status">
            Loading finance entries...
          </p>
        ) : entriesQuery.isError ? (
          <div className="flex flex-col items-start gap-md p-lg">
            <p role="alert" className="text-body-md text-brick-text">
              Could not load finance entries.
            </p>
            <Button variant="secondary" onClick={() => void entriesQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <DataTable
            caption="Finance ledger entries"
            columns={columns}
            rows={entries}
            rowKey={(e) => e.id}
            empty={
              <EmptyState
                title="No finance entries found"
                description="Record an income or expense entry using Add income or Add expense."
              />
            }
          />
        )}
      </Panel>

      {/* Slide-over Drawer for Add / Edit */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-ink/40">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingEntry ? 'Edit finance entry' : drawerType === 'INCOME' ? 'Add income' : 'Add expense'}
            className="flex h-full w-full max-w-md flex-col bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-border px-lg py-md">
              <h2 className="text-section-title text-ink">
                {editingEntry ? 'Edit finance entry' : drawerType === 'INCOME' ? 'Add income' : 'Add expense'}
              </h2>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setDrawerOpen(false)}
                className="rounded-control p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form noValidate onSubmit={handleDrawerSubmit} className="flex flex-1 flex-col gap-md overflow-y-auto p-lg">
              <TextField
                label="Date"
                type="date"
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
              />
              <SelectField
                label="Category"
                value={formCategoryId}
                options={drawerCategories.map((c) => ({ value: String(c.id), label: c.name }))}
                onChange={(e) => setFormCategoryId(e.target.value)}
              />
              <TextField
                label="Amount (KSh)"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="e.g. 1500.50"
                value={formAmountKsh}
                onChange={(e) => setFormAmountKsh(e.target.value)}
              />
              <TextField
                label="Description"
                value={formDescription}
                placeholder="What this entry is for"
                onChange={(e) => setFormDescription(e.target.value)}
              />
              {formError ? (
                <p role="alert" className="text-body-sm text-brick-text">
                  {formError}
                </p>
              ) : null}
              <div className="mt-auto flex justify-end gap-sm pt-md">
                <Button type="button" variant="secondary" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving...' : editingEntry ? 'Save changes' : 'Save entry'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Void Modal */}
      <Modal
        open={Boolean(voidTarget)}
        title="Void finance entry"
        onClose={() => setVoidTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVoidTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={voidMutation.isPending}
              onClick={() => {
                if (!voidTarget) return;
                if (voidReason.trim().length < 3) {
                  setVoidError('Enter a void reason (at least 3 characters).');
                  return;
                }
                voidMutation.mutate({ id: voidTarget.id, reason: voidReason.trim() });
              }}
            >
              {voidMutation.isPending ? 'Voiding...' : 'Confirm void'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-md">
          <p className="text-body-md text-ink">
            Voiding excludes this entry from income, expense, and profit totals while keeping an audit trail.
          </p>
          <TextField
            label="Void reason"
            value={voidReason}
            placeholder="Why this entry is being voided"
            onChange={(e) => setVoidReason(e.target.value)}
          />
          {voidError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {voidError}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
