import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatKsh,
  kshInputToMinor,
  SUPPLIER_CATEGORIES,
  SUPPLIER_DEFAULT_FINANCE_CATEGORY,
  SUPPLIER_PAYMENT_METHODS,
  updateSupplierSchema,
  type SupplierCategory,
  type SupplierDeliveryRecord,
  type SupplierPaymentMethod,
  type SupplierPaymentRecord,
  type SupplierStatementRow,
} from '@ziwani/shared';
import { ArrowLeft, Download, Plus, Star } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  Modal,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
} from '../components';
import { ApiError } from '../lib/api';
import { formatDate } from '../lib/format';
import { financeService } from '../services/finance';
import { suppliersService } from '../services/suppliers';
import {
  currentNairobiMonthStart,
  RatingStars,
  SUPPLIER_CATEGORY_LABEL,
  SUPPLIER_METHOD_LABEL,
  todayNairobiDate,
} from './supplierLabels';

type DetailTab = 'DELIVERIES' | 'PAYMENTS' | 'STATEMENT';

export function SupplierDetailPage() {
  const { id: idParam } = useParams();
  const supplierId = Number(idParam);
  const queryClient = useQueryClient();
  const toast = useToast();
  const todayNairobi = todayNairobiDate();

  const [tab, setTab] = useState<DetailTab>('DELIVERIES');
  const [headerError, setHeaderError] = useState<string | null>(null);

  // Edit supplier drawer state
  const [editSupplierOpen, setEditSupplierOpen] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    category: 'FEED' as SupplierCategory,
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    notes: '',
  });
  const [supFieldErrors, setSupFieldErrors] = useState<Record<string, string>>({});
  const [supFormError, setSupFormError] = useState<string | null>(null);

  // Delivery drawer state
  const [deliveryDrawerOpen, setDeliveryDrawerOpen] = useState(false);
  const [editingDelivery, setEditingDelivery] = useState<SupplierDeliveryRecord | null>(null);
  const [delForm, setDelForm] = useState({
    deliveryDate: todayNairobi,
    reference: '',
    description: '',
    amountKsh: '',
    notes: '',
    rating: null as number | null,
    ratingNote: '',
  });
  const [delFieldErrors, setDelFieldErrors] = useState<Record<string, string>>({});
  const [delFormError, setDelFormError] = useState<string | null>(null);

  // Void delivery modal state
  const [voidDeliveryTarget, setVoidDeliveryTarget] = useState<SupplierDeliveryRecord | null>(null);
  const [voidDeliveryReason, setVoidDeliveryReason] = useState('');
  const [voidDeliveryError, setVoidDeliveryError] = useState<string | null>(null);

  // Payment drawer state
  const [paymentDrawerOpen, setPaymentDrawerOpen] = useState(false);
  const [payForm, setPayForm] = useState({
    paymentDate: todayNairobi,
    amountKsh: '',
    method: 'MPESA' as SupplierPaymentMethod,
    reference: '',
    notes: '',
    financeCategoryId: '',
  });
  const [payFieldErrors, setPayFieldErrors] = useState<Record<string, string>>({});
  const [payFormError, setPayFormError] = useState<string | null>(null);

  // Void payment modal state
  const [voidPaymentTarget, setVoidPaymentTarget] = useState<SupplierPaymentRecord | null>(null);
  const [voidPaymentReason, setVoidPaymentReason] = useState('');
  const [voidPaymentError, setVoidPaymentError] = useState<string | null>(null);

  // Statement date range
  const [stmtFrom, setStmtFrom] = useState(currentNairobiMonthStart());
  const [stmtTo, setStmtTo] = useState(todayNairobi);
  const [exportError, setExportError] = useState<string | null>(null);

  const supplierQuery = useQuery({
    queryKey: ['supplier', supplierId],
    queryFn: () => suppliersService.get(supplierId),
    enabled: Number.isInteger(supplierId) && supplierId > 0,
  });

  const deliveriesQuery = useQuery({
    queryKey: ['supplier-deliveries', supplierId],
    queryFn: () => suppliersService.listDeliveries(supplierId, true),
    enabled: Number.isInteger(supplierId) && supplierId > 0,
  });

  const paymentsQuery = useQuery({
    queryKey: ['supplier-payments', supplierId],
    queryFn: () => suppliersService.listPayments(supplierId, true),
    enabled: Number.isInteger(supplierId) && supplierId > 0,
  });

  const statementQuery = useQuery({
    queryKey: ['supplier-statement', supplierId, stmtFrom, stmtTo],
    queryFn: () => suppliersService.getStatement(supplierId, { from: stmtFrom, to: stmtTo }),
    enabled: Number.isInteger(supplierId) && supplierId > 0 && tab === 'STATEMENT' && stmtFrom <= stmtTo,
  });

  const categoriesQuery = useQuery({
    queryKey: ['finance-categories'],
    queryFn: () => financeService.listCategories(),
    enabled: Number.isInteger(supplierId) && supplierId > 0,
  });

  const expenseCategories = (categoriesQuery.data ?? []).filter(
    (c) => c.isActive && c.type === 'EXPENSE',
  );

  function invalidateAll() {
    void queryClient.invalidateQueries({ queryKey: ['supplier', supplierId] });
    void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    void queryClient.invalidateQueries({ queryKey: ['supplier-deliveries', supplierId] });
    void queryClient.invalidateQueries({ queryKey: ['supplier-payments', supplierId] });
    void queryClient.invalidateQueries({ queryKey: ['supplier-statement', supplierId] });
    void queryClient.invalidateQueries({ queryKey: ['finance-entries'] });
    void queryClient.invalidateQueries({ queryKey: ['finance-summary'] });
  }

  const updateSupplierMutation = useMutation({
    mutationFn: (input: Parameters<typeof suppliersService.update>[1]) =>
      suppliersService.update(supplierId, input),
    onSuccess: () => {
      invalidateAll();
      toast.show('Supplier updated.', 'success');
      setEditSupplierOpen(false);
    },
    onError: (err) => {
      setSupFormError(err instanceof ApiError ? err.message : 'Could not update supplier.');
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: () => suppliersService.deactivate(supplierId),
    onSuccess: () => {
      setHeaderError(null);
      invalidateAll();
      toast.show('Supplier deactivated.', 'success');
    },
    onError: (err) => {
      setHeaderError(err instanceof ApiError ? err.message : 'Could not deactivate supplier.');
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: () => suppliersService.reactivate(supplierId),
    onSuccess: () => {
      setHeaderError(null);
      invalidateAll();
      toast.show('Supplier reactivated.', 'success');
    },
    onError: (err) => {
      setHeaderError(err instanceof ApiError ? err.message : 'Could not reactivate supplier.');
    },
  });

  const saveDeliveryMutation = useMutation({
    mutationFn: async (input: {
      deliveryDate: string;
      reference: string | null;
      description: string;
      amountMinor: number;
      notes: string | null;
      rating: number | null;
      ratingNote: string | null;
    }) =>
      editingDelivery
        ? suppliersService.updateDelivery(supplierId, editingDelivery.id, input)
        : suppliersService.createDelivery(supplierId, input),
    onSuccess: () => {
      invalidateAll();
      toast.show(editingDelivery ? 'Delivery updated.' : 'Delivery recorded.', 'success');
      setDeliveryDrawerOpen(false);
      setEditingDelivery(null);
    },
    onError: (err) => {
      setDelFormError(err instanceof ApiError ? err.message : 'Could not save delivery.');
    },
  });

  const voidDeliveryMutation = useMutation({
    mutationFn: ({ deliveryId, reason }: { deliveryId: number; reason: string }) =>
      suppliersService.voidDelivery(supplierId, deliveryId, { reason }),
    onSuccess: () => {
      invalidateAll();
      toast.show('Delivery voided.', 'success');
      setVoidDeliveryTarget(null);
      setVoidDeliveryReason('');
      setVoidDeliveryError(null);
    },
    onError: (err) => {
      setVoidDeliveryError(err instanceof ApiError ? err.message : 'Could not void delivery.');
    },
  });

  const createPaymentMutation = useMutation({
    mutationFn: (input: Parameters<typeof suppliersService.createPayment>[1]) =>
      suppliersService.createPayment(supplierId, input),
    onSuccess: () => {
      invalidateAll();
      toast.show('Payment recorded and added to Finance.', 'success');
      setPaymentDrawerOpen(false);
    },
    onError: (err) => {
      setPayFormError(err instanceof ApiError ? err.message : 'Could not record payment.');
    },
  });

  const voidPaymentMutation = useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: number; reason: string }) =>
      suppliersService.voidPayment(supplierId, paymentId, { reason }),
    onSuccess: () => {
      invalidateAll();
      toast.show('Payment voided.', 'success');
      setVoidPaymentTarget(null);
      setVoidPaymentReason('');
      setVoidPaymentError(null);
    },
    onError: (err) => {
      setVoidPaymentError(err instanceof ApiError ? err.message : 'Could not void payment.');
    },
  });

  const supplier = supplierQuery.data;

  function openEditSupplier() {
    if (!supplier) return;
    setSupForm({
      name: supplier.name,
      category: supplier.category,
      contactPerson: supplier.contactPerson ?? '',
      phone: supplier.phone ?? '',
      email: supplier.email ?? '',
      address: supplier.address ?? '',
      notes: supplier.notes ?? '',
    });
    setSupFieldErrors({});
    setSupFormError(null);
    setEditSupplierOpen(true);
  }

  function handleEditSupplierSubmit(e: FormEvent) {
    e.preventDefault();
    setSupFormError(null);
    const parsed = updateSupplierSchema.safeParse({
      name: supForm.name,
      category: supForm.category,
      contactPerson: supForm.contactPerson || null,
      phone: supForm.phone || null,
      email: supForm.email || null,
      address: supForm.address || null,
      notes: supForm.notes || null,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '');
        if (key && !next[key]) next[key] = issue.message;
      }
      setSupFieldErrors(next);
      return;
    }
    setSupFieldErrors({});
    updateSupplierMutation.mutate(parsed.data);
  }

  function openRecordDelivery() {
    setEditingDelivery(null);
    setDelForm({
      deliveryDate: todayNairobi,
      reference: '',
      description: '',
      amountKsh: '',
      notes: '',
      rating: null,
      ratingNote: '',
    });
    setDelFieldErrors({});
    setDelFormError(null);
    setDeliveryDrawerOpen(true);
  }

  function openEditDelivery(d: SupplierDeliveryRecord) {
    setEditingDelivery(d);
    const whole = Math.trunc(d.amountMinor / 100);
    const cents = d.amountMinor % 100;
    setDelForm({
      deliveryDate: d.nairobiDate,
      reference: d.reference ?? '',
      description: d.description,
      amountKsh: cents === 0 ? String(whole) : `${whole}.${String(cents).padStart(2, '0')}`,
      notes: d.notes ?? '',
      rating: d.rating,
      ratingNote: d.ratingNote ?? '',
    });
    setDelFieldErrors({});
    setDelFormError(null);
    setDeliveryDrawerOpen(true);
  }

  function handleDeliverySubmit(e: FormEvent) {
    e.preventDefault();
    setDelFormError(null);
    const next: Record<string, string> = {};

    if (!delForm.deliveryDate) {
      next.deliveryDate = 'Choose a delivery date.';
    } else if (delForm.deliveryDate > todayNairobi) {
      next.deliveryDate = 'Date cannot be later than today.';
    }

    if (delForm.description.trim().length < 2) {
      next.description = 'Enter a description (at least 2 characters).';
    }

    let amountMinor = 0;
    try {
      amountMinor = kshInputToMinor(delForm.amountKsh);
      if (amountMinor <= 0) next.amountKsh = 'Amount must be greater than zero.';
    } catch {
      next.amountKsh = 'Enter a valid KSh amount.';
    }

    if (Object.keys(next).length > 0) {
      setDelFieldErrors(next);
      return;
    }

    setDelFieldErrors({});
    saveDeliveryMutation.mutate({
      deliveryDate: delForm.deliveryDate,
      reference: delForm.reference.trim() || null,
      description: delForm.description.trim(),
      amountMinor,
      notes: delForm.notes.trim() || null,
      rating: delForm.rating,
      ratingNote: delForm.ratingNote.trim() || null,
    });
  }

  function handleVoidDeliverySubmit(e: FormEvent) {
    e.preventDefault();
    if (!voidDeliveryTarget) return;
    if (voidDeliveryReason.trim().length < 3) {
      setVoidDeliveryError('Enter a reason of at least 3 characters.');
      return;
    }
    setVoidDeliveryError(null);
    voidDeliveryMutation.mutate({
      deliveryId: voidDeliveryTarget.id,
      reason: voidDeliveryReason.trim(),
    });
  }

  function openRecordPayment() {
    if (!supplier) return;
    const defaultCatName = SUPPLIER_DEFAULT_FINANCE_CATEGORY[supplier.category];
    const matchedCat =
      (supplier.defaultFinanceCategoryId
        ? expenseCategories.find((c) => c.id === supplier.defaultFinanceCategoryId)
        : undefined) ??
      expenseCategories.find((c) => c.name === defaultCatName) ??
      expenseCategories[0];

    setPayForm({
      paymentDate: todayNairobi,
      amountKsh: '',
      method: 'MPESA',
      reference: '',
      notes: '',
      financeCategoryId: matchedCat ? String(matchedCat.id) : '',
    });
    setPayFieldErrors({});
    setPayFormError(null);
    setPaymentDrawerOpen(true);
  }

  function handlePaymentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supplier) return;
    setPayFormError(null);
    const next: Record<string, string> = {};

    if (!payForm.paymentDate) {
      next.paymentDate = 'Choose a payment date.';
    } else if (payForm.paymentDate > todayNairobi) {
      next.paymentDate = 'Date cannot be later than today.';
    }

    let amountMinor = 0;
    try {
      amountMinor = kshInputToMinor(payForm.amountKsh);
      if (amountMinor <= 0) {
        next.amountKsh = 'Amount must be greater than zero.';
      } else if (amountMinor > supplier.outstandingBalanceMinor) {
        next.amountKsh = `Amount cannot exceed the current balance of ${formatKsh(supplier.outstandingBalanceMinor)}.`;
      }
    } catch {
      next.amountKsh = 'Enter a valid KSh amount.';
    }

    const catId = Number(payForm.financeCategoryId);
    if (!payForm.financeCategoryId || !Number.isInteger(catId) || catId <= 0) {
      next.financeCategoryId = 'Select an expense category.';
    }

    if (Object.keys(next).length > 0) {
      setPayFieldErrors(next);
      return;
    }

    setPayFieldErrors({});
    createPaymentMutation.mutate({
      paymentDate: payForm.paymentDate,
      amountMinor,
      method: payForm.method,
      reference: payForm.reference.trim() || null,
      notes: payForm.notes.trim() || null,
      financeCategoryId: catId,
    });
  }

  function handleVoidPaymentSubmit(e: FormEvent) {
    e.preventDefault();
    if (!voidPaymentTarget) return;
    if (voidPaymentReason.trim().length < 3) {
      setVoidPaymentError('Enter a reason of at least 3 characters.');
      return;
    }
    setVoidPaymentError(null);
    voidPaymentMutation.mutate({
      paymentId: voidPaymentTarget.id,
      reason: voidPaymentReason.trim(),
    });
  }

  async function handleExportCsv() {
    if (!supplier) return;
    setExportError(null);
    const slug = supplier.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `supplier-${supplier.id}`;
    try {
      await suppliersService.downloadStatementCsv(
        supplier.id,
        { from: stmtFrom, to: stmtTo },
        `${slug}-statement-${stmtFrom}-to-${stmtTo}.csv`,
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export statement CSV.');
    }
  }

  if (supplierQuery.isLoading) {
    return <div className="p-lg text-body-sm text-ink-muted">Loading supplier…</div>;
  }

  if (supplierQuery.isError || !supplier) {
    return (
      <Panel className="p-lg">
        <p className="text-body-sm text-brick-text">
          {supplierQuery.error instanceof Error ? supplierQuery.error.message : 'Supplier not found.'}
        </p>
        <Link to="/suppliers" className="mt-md inline-flex min-h-[44px] items-center gap-xs text-pine underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to suppliers
        </Link>
      </Panel>
    );
  }

  const deliveryColumns: Column<SupplierDeliveryRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (d) => (
        <span className={d.voidedAt ? 'text-ink-muted line-through' : ''}>{formatDate(d.nairobiDate)}</span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (d) => (
        <span className={d.voidedAt ? 'text-ink-muted line-through' : ''}>{d.reference ?? '—'}</span>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      primary: true,
      render: (d) => (
        <div className="min-w-0">
          <span className={d.voidedAt ? 'text-ink-muted line-through' : 'font-medium text-ink'}>
            {d.description}
          </span>
          {d.voidedAt && d.voidReason ? (
            <p className="text-label-sm text-brick-text">Reason: {d.voidReason}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (d) => (
        <span className={d.voidedAt ? 'tabular-nums text-ink-muted line-through' : 'font-semibold tabular-nums'}>
          {formatKsh(d.amountMinor)}
        </span>
      ),
    },
    {
      key: 'rating',
      header: 'Rating',
      render: (d) => <RatingStars value={d.rating} emptyText="—" />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (d) =>
        d.voidedAt ? (
          <StatusDot tone="brick" label="Voided" />
        ) : (
          <StatusDot tone="green" label="Active" />
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (d) =>
        d.voidedAt ? (
          <span className="text-label-sm text-ink-muted">Voided</span>
        ) : (
          <div className="flex flex-wrap justify-end gap-xs">
            <Button variant="secondary" className="min-h-[44px]" onClick={() => openEditDelivery(d)}>
              Edit
            </Button>
            <Button
              variant="secondary"
              className="min-h-[44px]"
              onClick={() => {
                setVoidDeliveryTarget(d);
                setVoidDeliveryReason('');
                setVoidDeliveryError(null);
              }}
            >
              Void
            </Button>
          </div>
        ),
    },
  ];

  const paymentColumns: Column<SupplierPaymentRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (p) => (
        <span className={p.voidedAt ? 'text-ink-muted line-through' : ''}>{formatDate(p.nairobiDate)}</span>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      primary: true,
      render: (p) => (
        <div>
          <span className={p.voidedAt ? 'text-ink-muted line-through' : 'font-medium text-ink'}>
            {SUPPLIER_METHOD_LABEL[p.method] ?? p.method}
          </span>
          {p.voidedAt && p.voidReason ? (
            <p className="text-label-sm text-brick-text">Reason: {p.voidReason}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (p) => (
        <span className={p.voidedAt ? 'text-ink-muted line-through' : ''}>{p.reference ?? '—'}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (p) => (
        <span className={p.voidedAt ? 'tabular-nums text-ink-muted line-through' : 'font-semibold tabular-nums'}>
          {formatKsh(p.amountMinor)}
        </span>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (p) => p.financeCategoryName,
    },
    {
      key: 'status',
      header: 'Status',
      render: (p) =>
        p.voidedAt ? (
          <StatusDot tone="brick" label="Voided" />
        ) : (
          <StatusDot tone="green" label="Active" />
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (p) =>
        p.voidedAt ? (
          <span className="text-label-sm text-ink-muted">Voided</span>
        ) : (
          <Button
            variant="secondary"
            className="min-h-[44px]"
            onClick={() => {
              setVoidPaymentTarget(p);
              setVoidPaymentReason('');
              setVoidPaymentError(null);
            }}
          >
            Void
          </Button>
        ),
    },
  ];

  const statementColumns: Column<SupplierStatementRow>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (r) => (
        <span className={r.status === 'Voided' ? 'text-ink-muted line-through' : ''}>
          {formatDate(r.nairobiDate)}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => (
        <span className={r.status === 'Voided' ? 'text-ink-muted' : ''}>
          {r.kind === 'DELIVERY' ? 'Delivery' : 'Payment'}
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (r) => (
        <span className={r.status === 'Voided' ? 'text-ink-muted line-through' : ''}>{r.reference ?? '—'}</span>
      ),
    },
    {
      key: 'description',
      header: 'Description',
      primary: true,
      render: (r) => (
        <span className={r.status === 'Voided' ? 'text-ink-muted line-through' : ''}>{r.description}</span>
      ),
    },
    {
      key: 'debit',
      header: 'Debit',
      align: 'right',
      render: (r) =>
        r.debitMinor > 0 ? (
          <span className={r.status === 'Voided' ? 'tabular-nums text-ink-muted line-through' : 'tabular-nums'}>
            {formatKsh(r.debitMinor)}
          </span>
        ) : (
          <span className="text-ink-muted">—</span>
        ),
    },
    {
      key: 'credit',
      header: 'Credit',
      align: 'right',
      render: (r) =>
        r.creditMinor > 0 ? (
          <span className={r.status === 'Voided' ? 'tabular-nums text-ink-muted line-through' : 'tabular-nums'}>
            {formatKsh(r.creditMinor)}
          </span>
        ) : (
          <span className="text-ink-muted">—</span>
        ),
    },
    {
      key: 'running',
      header: 'Running balance',
      align: 'right',
      render: (r) => (
        <span className="font-semibold tabular-nums">{formatKsh(r.runningBalanceMinor)}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) =>
        r.status === 'Voided' ? (
          <StatusDot tone="brick" label="Voided" />
        ) : (
          <StatusDot tone="green" label="Active" />
        ),
    },
  ];

  const deliveries = deliveriesQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const statement = statementQuery.data;

  return (
    <div className="flex flex-col gap-lg overflow-x-hidden">
      <Panel className="p-lg">
        <div className="flex flex-col gap-md">
          <div className="flex flex-wrap items-start justify-between gap-md">
            <div className="min-w-0">
              <Link
                to="/suppliers"
                className="inline-flex min-h-[44px] items-center gap-xs text-body-sm text-pine hover:underline"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to suppliers
              </Link>
              <div className="mt-xs flex flex-wrap items-center gap-sm">
                <h1 className="text-page-title font-bold text-pine">{supplier.name}</h1>
                <StatusDot
                  tone={supplier.isActive ? 'green' : 'amber'}
                  label={supplier.isActive ? 'Active' : 'Inactive'}
                />
              </div>
              <p className="text-body-sm text-ink-muted">
                {SUPPLIER_CATEGORY_LABEL[supplier.category] ?? supplier.category}
                {supplier.contactPerson ? ` · ${supplier.contactPerson}` : ''}
              </p>
              <div className="mt-sm flex flex-wrap gap-x-lg gap-y-xs text-body-sm text-ink">
                {supplier.phone ? (
                  <a
                    href={`tel:${supplier.phone.replace(/\s+/g, '')}`}
                    className="inline-flex min-h-[44px] items-center text-pine underline"
                  >
                    {supplier.phone}
                  </a>
                ) : null}
                {supplier.email ? (
                  <span className="inline-flex min-h-[44px] items-center">{supplier.email}</span>
                ) : null}
                {supplier.address ? (
                  <span className="inline-flex min-h-[44px] items-center text-ink-muted">{supplier.address}</span>
                ) : null}
              </div>
              {supplier.notes ? <p className="mt-xs text-body-sm text-ink-muted">{supplier.notes}</p> : null}
            </div>

            <div className="flex flex-col items-start gap-sm sm:items-end">
              <div>
                <p className="text-label-sm text-ink-muted">Outstanding balance</p>
                {supplier.outstandingBalanceMinor > 0 ? (
                  <p className="text-section-title font-bold tabular-nums text-brick-text">
                    {formatKsh(supplier.outstandingBalanceMinor)}
                  </p>
                ) : (
                  <p className="text-section-title font-bold text-ink-muted">Nil</p>
                )}
              </div>
              <RatingStars
                value={supplier.averageRating}
                count={supplier.averageRating !== null ? supplier.ratingCount : undefined}
              />
              <div className="flex flex-wrap gap-xs">
                <Button variant="secondary" className="min-h-[44px]" onClick={openEditSupplier}>
                  Edit
                </Button>
                {supplier.isActive ? (
                  <Button
                    variant="secondary"
                    className="min-h-[44px]"
                    disabled={deactivateMutation.isPending}
                    onClick={() => {
                      setHeaderError(null);
                      deactivateMutation.mutate();
                    }}
                  >
                    {deactivateMutation.isPending ? 'Deactivating…' : 'Deactivate'}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    className="min-h-[44px]"
                    disabled={reactivateMutation.isPending}
                    onClick={() => {
                      setHeaderError(null);
                      reactivateMutation.mutate();
                    }}
                  >
                    {reactivateMutation.isPending ? 'Reactivating…' : 'Reactivate'}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {headerError ? (
            <p role="alert" className="rounded-control border border-brick/40 bg-brick-tint p-sm text-body-sm text-brick-text">
              {headerError}
            </p>
          ) : null}
        </div>
      </Panel>

      <div role="tablist" aria-label="Supplier sections" className="flex flex-wrap gap-xs">
        {(
          [
            { key: 'DELIVERIES', label: 'Deliveries' },
            { key: 'PAYMENTS', label: 'Payments' },
            { key: 'STATEMENT', label: 'Statement' },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-[44px] rounded-control border px-md text-label-md font-semibold ${
              tab === t.key
                ? 'border-pine bg-pine text-white'
                : 'border-border bg-white text-ink hover:bg-surface-subtle'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'DELIVERIES' ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border p-md">
            <h2 className="text-section-title font-semibold text-ink">Deliveries</h2>
            <Button
              className="min-h-[44px]"
              disabled={!supplier.isActive}
              onClick={openRecordDelivery}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record delivery
            </Button>
          </div>
          {deliveriesQuery.isLoading ? (
            <div className="p-lg text-center text-body-sm text-ink-muted">Loading deliveries…</div>
          ) : (
            <DataTable
              columns={deliveryColumns}
              rows={deliveries}
              rowKey={(d) => d.id}
              caption="Supplier deliveries"
              empty={
                <EmptyState
                  title="No deliveries recorded yet."
                  description="Record a delivery to track what the farm bought and owes."
                  action={
                    supplier.isActive ? (
                      <Button className="min-h-[44px]" onClick={openRecordDelivery}>
                        Record delivery
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
          )}
        </Panel>
      ) : null}

      {tab === 'PAYMENTS' ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-sm border-b border-border p-md">
            <h2 className="text-section-title font-semibold text-ink">Payments</h2>
            <Button
              className="min-h-[44px]"
              disabled={!supplier.isActive || supplier.outstandingBalanceMinor <= 0}
              onClick={openRecordPayment}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Record payment
            </Button>
          </div>
          {paymentsQuery.isLoading ? (
            <div className="p-lg text-center text-body-sm text-ink-muted">Loading payments…</div>
          ) : (
            <DataTable
              columns={paymentColumns}
              rows={payments}
              rowKey={(p) => p.id}
              caption="Supplier payments"
              empty={
                <EmptyState
                  title="No payments recorded yet."
                  description="Record a payment when the farm pays this supplier. It will also appear as an expense in Finance."
                />
              }
            />
          )}
        </Panel>
      ) : null}

      {tab === 'STATEMENT' ? (
        <Panel>
          <div className="flex flex-col gap-md border-b border-border p-md">
            <div className="flex flex-wrap items-end justify-between gap-md">
              <div className="grid grid-cols-1 gap-sm sm:grid-cols-2">
                <TextField
                  label="From"
                  type="date"
                  value={stmtFrom}
                  onChange={(e) => setStmtFrom(e.target.value)}
                  className="min-h-[44px]"
                />
                <TextField
                  label="To"
                  type="date"
                  value={stmtTo}
                  onChange={(e) => setStmtTo(e.target.value)}
                  className="min-h-[44px]"
                />
              </div>
              <Button
                variant="secondary"
                className="min-h-[44px]"
                disabled={stmtFrom > stmtTo}
                onClick={() => void handleExportCsv()}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Export CSV
              </Button>
            </div>
            {stmtFrom > stmtTo ? (
              <p role="alert" className="text-body-sm text-brick-text">
                Start date cannot be after end date.
              </p>
            ) : null}
            {exportError ? (
              <p role="alert" className="text-body-sm text-brick-text">
                {exportError}
              </p>
            ) : null}
            {statement ? (
              <div className="grid grid-cols-1 gap-sm sm:grid-cols-2">
                <div className="rounded-control border border-border bg-surface-subtle p-sm">
                  <p className="text-label-sm text-ink-muted">Opening balance</p>
                  <p className="text-body-md font-semibold tabular-nums text-ink">
                    {formatKsh(statement.openingBalanceMinor)}
                  </p>
                </div>
                <div className="rounded-control border border-border bg-surface-subtle p-sm">
                  <p className="text-label-sm text-ink-muted">Closing balance</p>
                  <p className="text-body-md font-semibold tabular-nums text-ink">
                    {formatKsh(statement.closingBalanceMinor)}
                  </p>
                </div>
              </div>
            ) : null}
          </div>
          {statementQuery.isLoading ? (
            <div className="p-lg text-center text-body-sm text-ink-muted">Loading statement…</div>
          ) : (
            <DataTable
              columns={statementColumns}
              rows={statement?.rows ?? []}
              rowKey={(r) => r.id}
              caption="Supplier statement"
              empty={
                <EmptyState
                  title="No activity in this date range."
                  description="Adjust the dates or record a delivery to see statement entries."
                />
              }
            />
          )}
        </Panel>
      ) : null}

      {/* Edit supplier drawer */}
      <Drawer open={editSupplierOpen} onClose={() => setEditSupplierOpen(false)} title="Edit supplier">
        <form onSubmit={handleEditSupplierSubmit} className="flex flex-col gap-md p-lg" noValidate>
          <TextField
            label="Supplier name"
            value={supForm.name}
            onChange={(e) => setSupForm((f) => ({ ...f, name: e.target.value }))}
            error={supFieldErrors.name}
            className="min-h-[44px]"
          />
          <SelectField
            label="Category"
            value={supForm.category}
            options={SUPPLIER_CATEGORIES.map((c) => ({ value: c, label: SUPPLIER_CATEGORY_LABEL[c] }))}
            onChange={(e) => setSupForm((f) => ({ ...f, category: e.target.value as SupplierCategory }))}
            className="min-h-[44px]"
          />
          <TextField
            label="Contact person (optional)"
            value={supForm.contactPerson}
            onChange={(e) => setSupForm((f) => ({ ...f, contactPerson: e.target.value }))}
            className="min-h-[44px]"
          />
          <TextField
            label="Phone (optional)"
            value={supForm.phone}
            onChange={(e) => setSupForm((f) => ({ ...f, phone: e.target.value }))}
            error={supFieldErrors.phone}
            className="min-h-[44px]"
          />
          <TextField
            label="Email (optional)"
            type="email"
            value={supForm.email}
            onChange={(e) => setSupForm((f) => ({ ...f, email: e.target.value }))}
            error={supFieldErrors.email}
            className="min-h-[44px]"
          />
          <TextField
            label="Address (optional)"
            value={supForm.address}
            onChange={(e) => setSupForm((f) => ({ ...f, address: e.target.value }))}
            className="min-h-[44px]"
          />
          <div>
            <label htmlFor="edit-supplier-notes" className="mb-xs block text-label-md font-label text-ink">
              Notes (optional)
            </label>
            <textarea
              id="edit-supplier-notes"
              rows={3}
              value={supForm.notes}
              onChange={(e) => setSupForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-control border border-border-strong bg-white p-sm text-body-md text-ink"
            />
          </div>
          {supFormError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {supFormError}
            </p>
          ) : null}
          <div className="flex flex-col gap-xs sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" className="min-h-[44px]" onClick={() => setEditSupplierOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={updateSupplierMutation.isPending}>
              {updateSupplierMutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Record / Edit delivery drawer */}
      <Drawer
        open={deliveryDrawerOpen}
        onClose={() => setDeliveryDrawerOpen(false)}
        title={editingDelivery ? 'Edit delivery' : 'Record delivery'}
      >
        <form onSubmit={handleDeliverySubmit} className="flex flex-col gap-md p-lg" noValidate>
          <TextField
            label="Delivery date"
            type="date"
            max={todayNairobi}
            value={delForm.deliveryDate}
            onChange={(e) => setDelForm((f) => ({ ...f, deliveryDate: e.target.value }))}
            error={delFieldErrors.deliveryDate}
            className="min-h-[44px]"
          />
          <TextField
            label="Reference or invoice number (optional)"
            value={delForm.reference}
            onChange={(e) => setDelForm((f) => ({ ...f, reference: e.target.value }))}
            className="min-h-[44px]"
          />
          <TextField
            label="Description"
            value={delForm.description}
            onChange={(e) => setDelForm((f) => ({ ...f, description: e.target.value }))}
            error={delFieldErrors.description}
            className="min-h-[44px]"
          />
          <TextField
            label="Amount (KSh)"
            inputMode="decimal"
            value={delForm.amountKsh}
            onChange={(e) => setDelForm((f) => ({ ...f, amountKsh: e.target.value }))}
            error={delFieldErrors.amountKsh}
            className="min-h-[44px]"
          />
          <div>
            <p className="mb-xs text-label-md font-label text-ink">Rating (optional)</p>
            <div className="flex flex-wrap items-center gap-xs" role="radiogroup" aria-label="Delivery rating">
              {[1, 2, 3, 4, 5].map((starVal) => {
                const active = delForm.rating !== null && starVal <= delForm.rating;
                return (
                  <button
                    key={starVal}
                    type="button"
                    role="radio"
                    aria-checked={delForm.rating === starVal}
                    aria-label={`${starVal} star${starVal === 1 ? '' : 's'}`}
                    onClick={() => setDelForm((f) => ({ ...f, rating: starVal }))}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control border border-border bg-white hover:bg-surface-subtle"
                  >
                    <Star
                      className={active ? 'h-5 w-5 fill-pine text-pine' : 'h-5 w-5 text-border-strong'}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
              {delForm.rating !== null ? (
                <button
                  type="button"
                  onClick={() => setDelForm((f) => ({ ...f, rating: null }))}
                  className="min-h-[44px] px-sm text-label-sm text-pine underline"
                >
                  Clear rating
                </button>
              ) : null}
            </div>
          </div>
          <TextField
            label="Rating note (optional)"
            value={delForm.ratingNote}
            onChange={(e) => setDelForm((f) => ({ ...f, ratingNote: e.target.value }))}
            className="min-h-[44px]"
          />
          <div>
            <label htmlFor="delivery-notes" className="mb-xs block text-label-md font-label text-ink">
              Notes (optional)
            </label>
            <textarea
              id="delivery-notes"
              rows={3}
              value={delForm.notes}
              onChange={(e) => setDelForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-control border border-border-strong bg-white p-sm text-body-md text-ink"
            />
          </div>
          {delFormError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {delFormError}
            </p>
          ) : null}
          <div className="flex flex-col gap-xs sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" className="min-h-[44px]" onClick={() => setDeliveryDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={saveDeliveryMutation.isPending}>
              {saveDeliveryMutation.isPending ? 'Saving…' : editingDelivery ? 'Save changes' : 'Save delivery'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Void delivery modal */}
      <Modal
        open={Boolean(voidDeliveryTarget)}
        title="Void delivery"
        onClose={() => setVoidDeliveryTarget(null)}
      >
        <form onSubmit={handleVoidDeliverySubmit} className="flex flex-col gap-md" noValidate>
          <p className="text-body-sm text-ink">
            Void delivery <strong>{voidDeliveryTarget?.description}</strong>?
          </p>
          <TextField
            label="Reason"
            value={voidDeliveryReason}
            onChange={(e) => setVoidDeliveryReason(e.target.value)}
            placeholder="Explain why this delivery is voided"
            className="min-h-[44px]"
          />
          {voidDeliveryError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {voidDeliveryError}
            </p>
          ) : null}
          <div className="flex flex-col gap-xs sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" className="min-h-[44px]" onClick={() => setVoidDeliveryTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={voidDeliveryMutation.isPending}>
              {voidDeliveryMutation.isPending ? 'Voiding…' : 'Confirm void'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record payment drawer */}
      <Drawer open={paymentDrawerOpen} onClose={() => setPaymentDrawerOpen(false)} title="Record payment">
        <form onSubmit={handlePaymentSubmit} className="flex flex-col gap-md p-lg" noValidate>
          <div className="rounded-control border border-border bg-surface-subtle p-sm text-body-sm text-ink">
            Current balance:{' '}
            <strong className="tabular-nums">{formatKsh(supplier.outstandingBalanceMinor)}</strong>
          </div>
          <TextField
            label="Payment date"
            type="date"
            max={todayNairobi}
            value={payForm.paymentDate}
            onChange={(e) => setPayForm((f) => ({ ...f, paymentDate: e.target.value }))}
            error={payFieldErrors.paymentDate}
            className="min-h-[44px]"
          />
          <TextField
            label="Amount (KSh)"
            inputMode="decimal"
            value={payForm.amountKsh}
            onChange={(e) => setPayForm((f) => ({ ...f, amountKsh: e.target.value }))}
            error={payFieldErrors.amountKsh}
            className="min-h-[44px]"
          />
          <SelectField
            label="Method"
            value={payForm.method}
            options={SUPPLIER_PAYMENT_METHODS.map((m) => ({ value: m, label: SUPPLIER_METHOD_LABEL[m] }))}
            onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value as SupplierPaymentMethod }))}
            className="min-h-[44px]"
          />
          <SelectField
            label="Finance category"
            value={payForm.financeCategoryId}
            options={expenseCategories.map((c) => ({ value: String(c.id), label: c.name }))}
            onChange={(e) => setPayForm((f) => ({ ...f, financeCategoryId: e.target.value }))}
            error={payFieldErrors.financeCategoryId}
            className="min-h-[44px]"
          />
          <p className="rounded-control border border-border bg-paper p-sm text-body-sm text-ink-muted">
            This will also be recorded as an expense in Finance.
          </p>
          <TextField
            label="Reference (optional)"
            value={payForm.reference}
            onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))}
            className="min-h-[44px]"
          />
          <div>
            <label htmlFor="payment-notes" className="mb-xs block text-label-md font-label text-ink">
              Notes (optional)
            </label>
            <textarea
              id="payment-notes"
              rows={3}
              value={payForm.notes}
              onChange={(e) => setPayForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-control border border-border-strong bg-white p-sm text-body-md text-ink"
            />
          </div>
          {payFormError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {payFormError}
            </p>
          ) : null}
          <div className="flex flex-col gap-xs sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" className="min-h-[44px]" onClick={() => setPaymentDrawerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={createPaymentMutation.isPending}>
              {createPaymentMutation.isPending ? 'Recording…' : 'Save payment'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Void payment modal */}
      <Modal
        open={Boolean(voidPaymentTarget)}
        title="Void payment"
        onClose={() => setVoidPaymentTarget(null)}
      >
        <form onSubmit={handleVoidPaymentSubmit} className="flex flex-col gap-md" noValidate>
          <p className="text-body-sm text-ink">
            Voiding this payment is permanent and will also void its expense entry in Finance.
          </p>
          <TextField
            label="Reason"
            value={voidPaymentReason}
            onChange={(e) => setVoidPaymentReason(e.target.value)}
            placeholder="Explain why this payment is voided"
            className="min-h-[44px]"
          />
          {voidPaymentError ? (
            <p role="alert" className="text-body-sm text-brick-text">
              {voidPaymentError}
            </p>
          ) : null}
          <div className="flex flex-col gap-xs sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" className="min-h-[44px]" onClick={() => setVoidPaymentTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" className="min-h-[44px]" disabled={voidPaymentMutation.isPending}>
              {voidPaymentMutation.isPending ? 'Voiding…' : 'Confirm void'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
