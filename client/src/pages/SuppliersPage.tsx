import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createSupplierSchema,
  formatKsh,
  SUPPLIER_CATEGORIES,
  type SupplierCategory,
  type SupplierSummary,
} from '@ziwani/shared';
import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
} from '../components';
import { ApiError } from '../lib/api';
import { suppliersService } from '../services/suppliers';
import { RatingStars, SUPPLIER_CATEGORY_LABEL } from './supplierLabels';

interface SupplierFormState {
  name: string;
  category: SupplierCategory;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  name: '',
  category: 'FEED',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
};

export function SuppliersPage() {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'' | SupplierCategory>('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const hasFilters = Boolean(search.trim() || categoryFilter || activeFilter !== 'ALL');

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', search.trim(), categoryFilter, activeFilter],
    queryFn: () =>
      suppliersService.list({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(categoryFilter ? { category: categoryFilter } : {}),
        ...(activeFilter === 'ACTIVE'
          ? { isActive: true }
          : activeFilter === 'INACTIVE'
            ? { isActive: false }
            : {}),
        pageSize: 100,
      }),
  });

  const createMutation = useMutation({
    mutationFn: suppliersService.create,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      toast.show(`Added supplier ${created.name}.`, 'success');
      setDrawerOpen(false);
      setForm(EMPTY_FORM);
      setFieldErrors({});
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Could not add supplier.');
    },
  });

  function openAddDrawer() {
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setDrawerOpen(true);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = createSupplierSchema.safeParse({
      name: form.name,
      category: form.category,
      contactPerson: form.contactPerson || null,
      phone: form.phone || null,
      email: form.email || null,
      address: form.address || null,
      notes: form.notes || null,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }
    setFieldErrors({});
    createMutation.mutate(parsed.data);
  }

  const columns: Column<SupplierSummary>[] = [
    {
      key: 'name',
      header: 'Supplier',
      primary: true,
      render: (s) => (
        <Link
          to={`/suppliers/${s.id}`}
          className="inline-flex min-h-[44px] items-center font-semibold text-pine hover:underline"
        >
          {s.name}
        </Link>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (s) => SUPPLIER_CATEGORY_LABEL[s.category] ?? s.category,
    },
    {
      key: 'phone',
      header: 'Phone',
      render: (s) =>
        s.phone ? (
          <a
            href={`tel:${s.phone.replace(/\s+/g, '')}`}
            className="inline-flex min-h-[44px] items-center text-pine underline"
          >
            {s.phone}
          </a>
        ) : (
          <span className="text-ink-muted">—</span>
        ),
    },
    {
      key: 'rating',
      header: 'Average rating',
      render: (s) => <RatingStars value={s.averageRating} count={s.averageRating !== null ? s.ratingCount : undefined} />,
    },
    {
      key: 'balance',
      header: 'Outstanding balance',
      align: 'right',
      render: (s) =>
        s.outstandingBalanceMinor > 0 ? (
          <span className="font-semibold tabular-nums text-brick-text">
            {formatKsh(s.outstandingBalanceMinor)}
          </span>
        ) : (
          <span className="text-ink-muted">Nil</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <StatusDot tone={s.isActive ? 'green' : 'amber'} label={s.isActive ? 'Active' : 'Inactive'} />
      ),
    },
  ];

  const items = suppliersQuery.data?.items ?? [];

  return (
    <div className="flex flex-col gap-lg overflow-x-hidden">
      <PageHeader
        description="Track farm suppliers, deliveries, ratings, payments, and outstanding balances."
        actions={
          <Button className="min-h-[44px]" onClick={openAddDrawer}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add supplier
          </Button>
        }
      />

      <Panel>
        <div className="flex flex-col gap-md border-b border-border p-md">
          <div className="grid grid-cols-1 gap-sm sm:grid-cols-[1fr_200px]">
            <TextField
              label="Search suppliers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, contact, or phone"
              className="min-h-[44px]"
            />
            <SelectField
              label="Status"
              value={activeFilter}
              options={[
                { value: 'ALL', label: 'All statuses' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
              ]}
              onChange={(e) => setActiveFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
              className="min-h-[44px]"
            />
          </div>

          <div className="flex flex-wrap gap-xs" role="group" aria-label="Filter by category">
            <button
              type="button"
              onClick={() => setCategoryFilter('')}
              aria-pressed={categoryFilter === ''}
              className={`min-h-[44px] rounded-control border px-md text-label-md font-medium ${
                categoryFilter === ''
                  ? 'border-pine bg-pine text-white'
                  : 'border-border bg-white text-ink hover:bg-surface-subtle'
              }`}
            >
              All
            </button>
            {SUPPLIER_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                aria-pressed={categoryFilter === cat}
                className={`min-h-[44px] rounded-control border px-md text-label-md font-medium ${
                  categoryFilter === cat
                    ? 'border-pine bg-pine text-white'
                    : 'border-border bg-white text-ink hover:bg-surface-subtle'
                }`}
              >
                {SUPPLIER_CATEGORY_LABEL[cat]}
              </button>
            ))}
          </div>
        </div>

        {suppliersQuery.isLoading ? (
          <div className="p-lg text-center text-body-sm text-ink-muted">Loading suppliers…</div>
        ) : suppliersQuery.isError ? (
          <div role="alert" className="p-lg text-center text-body-sm text-brick-text">
            {suppliersQuery.error instanceof Error ? suppliersQuery.error.message : 'Could not load suppliers.'}
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={items}
            rowKey={(s) => s.id}
            caption="Suppliers"
            empty={
              hasFilters ? (
                <EmptyState
                  title="No matching suppliers"
                  description="Try adjusting your search or filters."
                  action={
                    <Button
                      variant="secondary"
                      className="min-h-[44px]"
                      onClick={() => {
                        setSearch('');
                        setCategoryFilter('');
                        setActiveFilter('ALL');
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title="No suppliers yet. Add the first one."
                  description="Record suppliers to track deliveries, payments, and balances owed."
                  action={
                    <Button className="min-h-[44px]" onClick={openAddDrawer}>
                      Add supplier
                    </Button>
                  }
                />
              )
            }
          />
        )}
      </Panel>

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="Add supplier">
        <form onSubmit={handleSubmit} className="flex flex-col gap-md p-lg" noValidate>
          <TextField
            label="Supplier name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            error={fieldErrors.name}
            required
            className="min-h-[44px]"
          />
          <SelectField
            label="Category"
            value={form.category}
            options={SUPPLIER_CATEGORIES.map((c) => ({ value: c, label: SUPPLIER_CATEGORY_LABEL[c] }))}
            onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as SupplierCategory }))}
            error={fieldErrors.category}
            className="min-h-[44px]"
          />
          <TextField
            label="Contact person (optional)"
            value={form.contactPerson}
            onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))}
            error={fieldErrors.contactPerson}
            className="min-h-[44px]"
          />
          <TextField
            label="Phone (optional)"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            placeholder="07XX XXX XXX or +254..."
            error={fieldErrors.phone}
            className="min-h-[44px]"
          />
          <TextField
            label="Email (optional)"
            type="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            error={fieldErrors.email}
            className="min-h-[44px]"
          />
          <TextField
            label="Address (optional)"
            value={form.address}
            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            error={fieldErrors.address}
            className="min-h-[44px]"
          />
          <div>
            <label htmlFor="supplier-notes" className="mb-xs block text-label-md font-label text-ink">
              Notes (optional)
            </label>
            <textarea
              id="supplier-notes"
              rows={3}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-control border border-border-strong bg-white p-sm text-body-md text-ink"
            />
          </div>

          {formError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {formError}
            </p>
          ) : null}

          <div className="flex flex-col gap-xs pt-xs sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              className="min-h-[44px]"
              onClick={() => setDrawerOpen(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Saving…' : 'Save supplier'}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
