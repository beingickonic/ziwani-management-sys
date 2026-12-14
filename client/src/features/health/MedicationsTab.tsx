import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MEDICATION_BASE_UNITS,
  MEDICATION_FORMULATIONS,
  MEDICATION_MOVEMENT_TYPES,
  MEDICATION_PRODUCT_TYPES,
  adjustMedicationStockSchema,
  createMedicationSchema,
  issueMedicationStockSchema,
  receiveMedicationStockSchema,
  reverseMedicationMovementSchema,
  type MedicationBaseUnit,
  type MedicationBatchItem,
  type MedicationFormulation,
  type MedicationItem,
  type MedicationMovementType,
  type MedicationProductType,
  type MedicationReconciliationReport,
  type MedicationStockMovementItem,
} from '@ziwani/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Button,
  DataTable,
  EmptyState,
  Modal,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
  type Column,
} from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { poultryHealthService } from '../../services/poultryHealth';
import {
  BATCH_STATUS_LABEL,
  BATCH_STATUS_TONE,
  MEDICATION_FORMULATION_LABEL,
  MEDICATION_MOVEMENT_LABEL,
  MEDICATION_MOVEMENT_TONE,
  MEDICATION_PRODUCT_LABEL,
} from './healthLabels';

type SubView = 'catalogue' | 'movements' | 'reconciliation';

function compatibleUnitsFor(baseUnit: MedicationBaseUnit): MedicationBaseUnit[] {
  if (baseUnit === 'ML') return ['ML', 'L'];
  if (baseUnit === 'G') return ['G', 'KG'];
  if (baseUnit === 'MG') return ['MG', 'G'];
  return [baseUnit];
}

export function MedicationsTab({
  canManage,
  isAdmin,
}: {
  canManage: boolean;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [subView, setSubView] = useState<SubView>('catalogue');
  const [nearExpiryDays, setNearExpiryDays] = useState(30);
  const [search, setSearch] = useState('');
  const [productFilter, setProductFilter] = useState<MedicationProductType | ''>('');
  const [mvSearch, setMvSearch] = useState('');
  const [mvMedId, setMvMedId] = useState('');
  const [mvType, setMvType] = useState<MedicationMovementType | ''>('');
  const [mvFrom, setMvFrom] = useState('');
  const [mvTo, setMvTo] = useState('');

  const [medModal, setMedModal] = useState<{ open: boolean; editing: MedicationItem | null }>({
    open: false,
    editing: null,
  });
  const [detailMedId, setDetailMedId] = useState<number | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [reverseMovement, setReverseMovement] = useState<MedicationStockMovementItem | null>(null);
  const [reconReport, setReconReport] = useState<MedicationReconciliationReport | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['medication-summary', nearExpiryDays],
    queryFn: () => poultryHealthService.medicationSummary(nearExpiryDays),
  });

  const medsQuery = useQuery({
    queryKey: ['medications', search, productFilter, nearExpiryDays],
    queryFn: () =>
      poultryHealthService.listMedications({
        search: search || undefined,
        productType: productFilter || undefined,
        nearExpiryDays,
      }),
  });

  const movementsQuery = useQuery({
    queryKey: ['medication-movements', mvSearch, mvMedId, mvType, mvFrom, mvTo],
    queryFn: () =>
      poultryHealthService.listMedicationMovements({
        search: mvSearch || undefined,
        medicationId: mvMedId ? Number(mvMedId) : undefined,
        movementType: mvType || undefined,
        from: mvFrom || undefined,
        to: mvTo || undefined,
        pageSize: 50,
      }),
    enabled: subView === 'movements',
  });

  const toggleActive = useMutation({
    mutationFn: (m: MedicationItem) => poultryHealthService.updateMedication(m.id, { isActive: !m.isActive }),
    onSuccess: (m) => {
      toast.show(m.isActive ? `Activated ${m.code}` : `Deactivated ${m.code}`);
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.message : 'Could not update medication.', 'error'),
  });

  const reconcileMutation = useMutation({
    mutationFn: poultryHealthService.reconcileMedications,
    onSuccess: (report) => {
      setReconReport(report);
      toast.show(
        report.ok
          ? 'Reconciliation balanced (0 mismatches)'
          : `Reconciliation found ${report.mismatches.length} mismatch(es)`,
        report.ok ? 'success' : 'error',
      );
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.message : 'Reconciliation failed.', 'error'),
  });

  const meds = medsQuery.data ?? [];
  const activeMeds = meds.filter((m) => m.isActive);
  const sum = summaryQuery.data;

  const medColumns: Column<MedicationItem>[] = [
    { key: 'code', header: 'Code', primary: true, render: (m) => m.code },
    { key: 'name', header: 'Medication', render: (m) => `${m.name} (${m.activeIngredient})` },
    { key: 'type', header: 'Type', render: (m) => MEDICATION_PRODUCT_LABEL[m.productType] },
    {
      key: 'usable',
      header: 'Usable stock',
      align: 'right',
      render: (m) => `${formatNumber(m.usableStockUnits)} ${m.baseUnit}`,
    },
    {
      key: 'batches',
      header: 'Batches',
      render: (m) =>
        `${m.availableBatchCount} avail` +
        (m.nearExpiryBatchCount > 0 ? `, ${m.nearExpiryBatchCount} near exp` : '') +
        (m.expiredBatchCount > 0 ? `, ${m.expiredBatchCount} expired` : ''),
    },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <StatusDot
          tone={!m.isActive ? 'grey' : m.isLowStock ? 'amber' : 'green'}
          label={!m.isActive ? 'Inactive' : m.isLowStock ? 'Low stock' : 'Active'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (m) => (
        <div className="flex flex-wrap justify-end gap-xs">
          <Button variant="secondary" onClick={() => setDetailMedId(m.id)}>
            Batches
          </Button>
          {canManage && (
            <>
              <Button variant="secondary" onClick={() => setMedModal({ open: true, editing: m })}>
                Edit
              </Button>
              <Button variant="secondary" disabled={toggleActive.isPending} onClick={() => toggleActive.mutate(m)}>
                {m.isActive ? 'Deactivate' : 'Activate'}
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  const movementColumns: Column<MedicationStockMovementItem>[] = [
    { key: 'date', header: 'Date', primary: true, render: (mv) => formatDate(mv.movementDate) },
    { key: 'med', header: 'Medication', render: (mv) => `${mv.medicationCode ?? ''} ${mv.medicationName ?? ''}` },
    { key: 'batch', header: 'Batch', render: (mv) => mv.batchNumber ?? '-' },
    {
      key: 'type',
      header: 'Movement',
      render: (mv) => (
        <StatusDot tone={MEDICATION_MOVEMENT_TONE[mv.movementType]} label={MEDICATION_MOVEMENT_LABEL[mv.movementType]} />
      ),
    },
    {
      key: 'qty',
      header: 'Delta',
      align: 'right',
      render: (mv) =>
        `${mv.quantityDeltaUnits > 0 ? '+' : ''}${formatNumber(mv.quantityDeltaUnits)} ${mv.baseUnit ?? ''}`,
    },
    {
      key: 'balances',
      header: 'Before / After',
      align: 'right',
      render: (mv) => `${formatNumber(mv.balanceBeforeUnits)} -> ${formatNumber(mv.balanceAfterUnits)}`,
    },
    { key: 'actor', header: 'Actor', render: (mv) => mv.recordedByName ?? '-' },
    { key: 'reason', header: 'Reason / Notes', render: (mv) => mv.reason ?? mv.notes ?? '-' },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Action',
            align: 'right' as const,
            render: (mv: MedicationStockMovementItem) =>
              mv.movementType !== 'STOCK_REVERSAL' && !mv.isReversed ? (
                <Button variant="secondary" onClick={() => setReverseMovement(mv)}>
                  Reverse
                </Button>
              ) : (
                <span className="text-label-sm text-ink-muted">{mv.isReversed ? 'Reversed' : '-'}</span>
              ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-lg">
      {sum && (
        <>
          <div className="grid grid-cols-2 gap-md lg:grid-cols-5">
            {[
              { label: 'Active medications', value: formatNumber(sum.activeMedicationsCount) },
              { label: 'Available batches', value: formatNumber(sum.availableBatchesCount) },
              { label: 'Low-stock alerts', value: formatNumber(sum.lowStockMedicationsCount) },
              { label: `Near expiry (${sum.nearExpiryDays}d)`, value: formatNumber(sum.nearExpiryBatchesCount) },
              { label: 'Expired batches', value: formatNumber(sum.expiredBatchesCount) },
            ].map((k) => (
              <Panel key={k.label}>
                <p className="text-label-sm text-ink-subtle">{k.label}</p>
                <p className="mt-xs text-numeric-stat tabular-nums text-ink">{k.value}</p>
              </Panel>
            ))}
          </div>

          {(sum.lowStockAlerts.length > 0 || sum.expiryAlerts.length > 0) && (
            <div className="grid grid-cols-1 gap-md lg:grid-cols-2">
              {sum.lowStockAlerts.length > 0 && (
                <Panel title="Low medication stock">
                  <ul className="space-y-xs">
                    {sum.lowStockAlerts.map((a) => (
                      <li key={a.medicationId} className="text-body-md text-ink">
                        <StatusDot
                          tone="amber"
                          label={`${a.code} — ${a.name}: ${formatNumber(a.usableStockUnits)} ${a.baseUnit} (threshold ${formatNumber(a.lowStockThresholdUnits)})`}
                        />
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
              {sum.expiryAlerts.length > 0 && (
                <Panel title="Batch expiry alerts">
                  <ul className="space-y-xs">
                    {sum.expiryAlerts.map((a) => (
                      <li key={a.batchId} className="text-body-md text-ink">
                        <StatusDot
                          tone={a.status === 'EXPIRED' ? 'brick' : 'amber'}
                          label={`${a.medicationCode} batch ${a.batchNumber} (${formatNumber(a.currentQuantityUnits)} ${a.baseUnit}) — ${a.status === 'EXPIRED' ? 'Expired' : 'Expires'} ${formatDate(a.expiryDate)}`}
                        />
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div className="flex flex-wrap gap-sm">
          {([
            ['catalogue', 'Catalogue & Batches'],
            ['movements', 'Movement history'],
            ...(isAdmin ? ([['reconciliation', 'Reconciliation']] as const) : []),
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubView(key)}
              className={`rounded-control border px-md py-xs text-label-md ${
                subView === key
                  ? 'border-pine bg-pine text-white'
                  : 'border-border bg-white text-ink hover:bg-paper-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-sm">
          <div className="w-40">
            <SelectField
              label="Expiry window"
              value={String(nearExpiryDays)}
              onChange={(e) => setNearExpiryDays(Number(e.target.value))}
              options={[
                { value: '14', label: '14 days' },
                { value: '30', label: '30 days' },
                { value: '60', label: '60 days' },
                { value: '90', label: '90 days' },
              ]}
            />
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-sm pt-md">
              <Button variant="secondary" onClick={() => setMedModal({ open: true, editing: null })}>
                <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
                Add medication
              </Button>
              <Button variant="secondary" onClick={() => setReceiveOpen(true)}>
                Receive stock
              </Button>
              <Button variant="secondary" onClick={() => setAdjustOpen(true)}>
                Adjust stock
              </Button>
              <Button onClick={() => setIssueOpen(true)}>Issue stock</Button>
            </div>
          )}
        </div>
      </div>

      {subView === 'catalogue' && (
        <Panel title="Medication catalogue">
          <div className="mb-md grid grid-cols-1 gap-md sm:grid-cols-2">
            <TextField
              label="Search medications"
              placeholder="Code, name, or active ingredient"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <SelectField
              label="Product type"
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value as MedicationProductType | '')}
              options={[
                { value: '', label: 'All product types' },
                ...MEDICATION_PRODUCT_TYPES.map((t) => ({ value: t, label: MEDICATION_PRODUCT_LABEL[t] })),
              ]}
            />
          </div>
          {medsQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted">Loading medications...</p>
          ) : meds.length === 0 ? (
            <EmptyState title="No medications found" description="Add medications to begin tracking batches and stock." />
          ) : (
            <DataTable caption="Medication catalogue" columns={medColumns} rows={meds} rowKey={(m) => m.id} />
          )}
        </Panel>
      )}

      {subView === 'movements' && (
        <Panel title="Medication stock movement ledger">
          <div className="mb-md grid grid-cols-1 gap-md sm:grid-cols-2 lg:grid-cols-5">
            <TextField
              label="Search batch / reason"
              placeholder="Batch no., ref, or reason"
              value={mvSearch}
              onChange={(e) => setMvSearch(e.target.value)}
            />
            <SelectField
              label="Medication"
              value={mvMedId}
              onChange={(e) => setMvMedId(e.target.value)}
              options={[
                { value: '', label: 'All medications' },
                ...meds.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name}` })),
              ]}
            />
            <SelectField
              label="Movement type"
              value={mvType}
              onChange={(e) => setMvType(e.target.value as MedicationMovementType | '')}
              options={[
                { value: '', label: 'All movement types' },
                ...MEDICATION_MOVEMENT_TYPES.map((t) => ({ value: t, label: MEDICATION_MOVEMENT_LABEL[t] })),
              ]}
            />
            <TextField label="From date" type="date" value={mvFrom} onChange={(e) => setMvFrom(e.target.value)} />
            <TextField label="To date" type="date" value={mvTo} onChange={(e) => setMvTo(e.target.value)} />
          </div>
          {movementsQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted">Loading movements...</p>
          ) : movementsQuery.isError ? (
            <p role="alert" className="text-body-md text-brick-text">
              {movementsQuery.error instanceof ApiError ? movementsQuery.error.message : 'Could not load movements.'}
            </p>
          ) : (movementsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No stock movements recorded" description="Receipts, issues, adjustments, and reversals appear here." />
          ) : (
            <DataTable
              caption="Medication stock movement ledger"
              columns={movementColumns}
              rows={movementsQuery.data?.items ?? []}
              rowKey={(mv) => mv.id}
            />
          )}
        </Panel>
      )}

      {subView === 'reconciliation' && isAdmin && (
        <Panel
          title="Ledger reconciliation"
          action={
            <Button disabled={reconcileMutation.isPending} onClick={() => reconcileMutation.mutate()}>
              <RefreshCw className="mr-xs h-4 w-4" aria-hidden="true" />
              {reconcileMutation.isPending ? 'Checking...' : 'Run reconciliation'}
            </Button>
          }
        >
          {!reconReport ? (
            <p className="text-body-md text-ink-muted">
              Compares stored medication and batch balances against the immutable movement ledger without modifying balances.
            </p>
          ) : (
            <div className="space-y-md">
              <div className="flex flex-wrap items-center gap-md">
                <StatusDot
                  tone={reconReport.ok ? 'green' : 'brick'}
                  label={
                    reconReport.ok
                      ? `Balanced (${reconReport.checkedMedications} medications, ${reconReport.checkedBatches} batches)`
                      : `${reconReport.mismatches.length} mismatch(es) detected`
                  }
                />
              </div>
              {reconReport.mismatches.length > 0 && (
                <DataTable
                  caption="Reconciliation mismatches"
                  rowKey={(r) => `${r.medicationId}-${r.batchId ?? 'med'}`}
                  rows={reconReport.mismatches}
                  columns={[
                    { key: 'med', header: 'Medication', primary: true, render: (r) => `${r.medicationCode} — ${r.medicationName}` },
                    { key: 'batch', header: 'Batch', render: (r) => r.batchNumber ?? '(Medication total)' },
                    { key: 'stored', header: 'Stored', align: 'right', render: (r) => formatNumber(r.storedBalanceUnits) },
                    { key: 'ledger', header: 'Ledger', align: 'right', render: (r) => formatNumber(r.ledgerBalanceUnits) },
                    { key: 'diff', header: 'Difference', align: 'right', render: (r) => formatNumber(r.differenceUnits) },
                  ]}
                />
              )}
            </div>
          )}
        </Panel>
      )}

      <MedicationBatchesModal
        medicationId={detailMedId}
        nearExpiryDays={nearExpiryDays}
        onClose={() => setDetailMedId(null)}
      />

      {canManage && (
        <>
          <MedicationModal
            open={medModal.open}
            editing={medModal.editing}
            onClose={() => setMedModal({ open: false, editing: null })}
          />
          <ReceiveStockModal
            open={receiveOpen}
            medications={activeMeds}
            onClose={() => setReceiveOpen(false)}
          />
          <IssueStockModal
            open={issueOpen}
            medications={activeMeds}
            nearExpiryDays={nearExpiryDays}
            onClose={() => setIssueOpen(false)}
          />
          <AdjustStockModal
            open={adjustOpen}
            medications={activeMeds}
            nearExpiryDays={nearExpiryDays}
            onClose={() => setAdjustOpen(false)}
          />
          <ReverseMovementModal
            movement={reverseMovement}
            onClose={() => setReverseMovement(null)}
          />
        </>
      )}
    </div>
  );
}

function MedicationBatchesModal({
  medicationId,
  nearExpiryDays,
  onClose,
}: {
  medicationId: number | null;
  nearExpiryDays: number;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['medication-detail', medicationId, nearExpiryDays],
    queryFn: () => poultryHealthService.getMedication(medicationId!, nearExpiryDays),
    enabled: medicationId !== null,
  });

  const cols: Column<MedicationBatchItem>[] = [
    { key: 'batch', header: 'Batch', primary: true, render: (b) => b.batchNumber },
    { key: 'expiry', header: 'Expiry date', render: (b) => formatDate(b.expiryDate) },
    {
      key: 'rem',
      header: 'Remaining / Initial',
      align: 'right',
      render: (b) => `${formatNumber(b.currentQuantityUnits)} / ${formatNumber(b.initialQuantityUnits)} ${b.baseUnit ?? ''}`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) => <StatusDot tone={BATCH_STATUS_TONE[b.batchStatus]} label={BATCH_STATUS_LABEL[b.batchStatus]} />,
    },
  ];

  return (
    <Modal
      open={medicationId !== null}
      onClose={onClose}
      title={q.data ? `${q.data.medication.code} — ${q.data.medication.name}` : 'Medication batches'}
    >
      {q.isLoading ? (
        <p className="py-md text-body-md text-ink-muted" role="status">
          Loading batches...
        </p>
      ) : q.isError ? (
        <div className="space-y-sm py-sm">
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {q.error instanceof ApiError ? q.error.message : 'Could not load medication batches.'}
          </p>
          <Button type="button" variant="secondary" onClick={() => void q.refetch()}>
            Try again
          </Button>
        </div>
      ) : q.data ? (
        <div className="space-y-md">
          <p className="text-body-md text-ink-muted">
            Unit: <strong>{q.data.medication.baseUnit}</strong> · Usable stock:{' '}
            <strong>{formatNumber(q.data.medication.usableStockUnits)} {q.data.medication.baseUnit}</strong>
          </p>
          {q.data.batches.length === 0 ? (
            <EmptyState title="No batches received" description="Receive stock to register a batch." />
          ) : (
            <DataTable caption="Medication batches" columns={cols} rows={q.data.batches} rowKey={(b) => b.id} />
          )}
        </div>
      ) : null}
    </Modal>
  );
}

function MedicationModal({
  open,
  editing,
  onClose,
}: {
  open: boolean;
  editing: MedicationItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createMedicationSchema),
    defaultValues: {
      code: '',
      name: '',
      activeIngredient: '',
      productType: 'ANTICOCCIDIAL' as MedicationProductType,
      formulation: 'POWDER' as MedicationFormulation,
      baseUnit: 'G' as MedicationBaseUnit,
    },
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      reset({
        code: editing?.code ?? '',
        name: editing?.name ?? '',
        activeIngredient: editing?.activeIngredient ?? '',
        productType: editing?.productType ?? 'ANTICOCCIDIAL',
        manufacturer: editing?.manufacturer ?? '',
        formulation: editing?.formulation ?? 'POWDER',
        baseUnit: editing?.baseUnit ?? 'G',
        lowStockThresholdUnits: editing?.lowStockThresholdUnits ?? undefined,
        storageInstructions: editing?.storageInstructions ?? '',
        supplierRef: editing?.supplierRef ?? '',
        description: editing?.description ?? '',
      });
    }
  }, [open, editing, reset]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof createMedicationSchema.parse>) =>
      editing
        ? poultryHealthService.updateMedication(editing.id, {
            name: d.name,
            activeIngredient: d.activeIngredient,
            productType: d.productType,
            manufacturer: d.manufacturer,
            formulation: d.formulation,
            lowStockThresholdUnits: d.lowStockThresholdUnits ?? null,
            storageInstructions: d.storageInstructions,
            supplierRef: d.supplierRef,
            description: d.description,
          })
        : poultryHealthService.createMedication(d),
    onSuccess: (m) => {
      toast.show(editing ? `Updated ${m.code}` : `Registered ${m.code}`);
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not save medication.'),
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit ${editing.code}` : 'Add medication'}>
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Code" disabled={Boolean(editing)} error={errors.code?.message} {...register('code')} />
          <TextField label="Medication name" error={errors.name?.message} {...register('name')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Active ingredient" error={errors.activeIngredient?.message} {...register('activeIngredient')} />
          <TextField label="Manufacturer" {...register('manufacturer')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <SelectField
            label="Product type"
            options={MEDICATION_PRODUCT_TYPES.map((t) => ({ value: t, label: MEDICATION_PRODUCT_LABEL[t] }))}
            {...register('productType')}
          />
          <SelectField
            label="Formulation"
            options={MEDICATION_FORMULATIONS.map((f) => ({ value: f, label: MEDICATION_FORMULATION_LABEL[f] }))}
            {...register('formulation')}
          />
          <SelectField
            label="Stock base unit"
            disabled={Boolean(editing)}
            options={MEDICATION_BASE_UNITS.map((u) => ({ value: u, label: u }))}
            {...register('baseUnit')}
          />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField
            label="Low-stock threshold (base units)"
            type="number"
            min={0}
            {...register('lowStockThresholdUnits', {
              setValueAs: (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
            })}
          />
          <TextField label="Supplier reference" {...register('supplierRef')} />
        </div>
        <TextField label="Storage instructions" {...register('storageInstructions')} />
        <TextField label="Description" {...register('description')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save medication'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReceiveStockModal({
  open,
  medications,
  onClose,
}: {
  open: boolean;
  medications: MedicationItem[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(receiveMedicationStockSchema),
    defaultValues: {
      medicationId: medications[0]?.id,
      movementDate: today,
      idempotencyKey: 'placeholder-key',
    },
  });

  const medId = Number(watch('medicationId') || 0);
  const selectedMed = medications.find((m) => m.id === medId);
  const unitOptions = selectedMed ? compatibleUnitsFor(selectedMed.baseUnit) : MEDICATION_BASE_UNITS;

  useEffect(() => {
    if (open) {
      setErr(null);
      const k = crypto.randomUUID();
      setIdemKey(k);
      const first = medications[0];
      reset({
        medicationId: first?.id,
        batchNumber: '',
        expiryDate: '',
        quantity: undefined,
        unit: first?.baseUnit,
        movementDate: today,
        supplierRef: '',
        referenceNo: '',
        notes: '',
        idempotencyKey: k,
      });
    }
  }, [open, medications, reset, today]);

  useEffect(() => {
    if (selectedMed) setValue('unit', selectedMed.baseUnit);
  }, [selectedMed, setValue]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof receiveMedicationStockSchema.parse>) =>
      poultryHealthService.receiveMedicationStock({ ...d, idempotencyKey: idemKey }),
    onSuccess: () => {
      toast.show('Medication stock received');
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-movements'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not receive stock.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Receive medication stock">
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <SelectField
          label="Medication"
          error={errors.medicationId?.message}
          options={[
            { value: '', label: 'Select medication' },
            ...medications.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name} (${m.baseUnit})` })),
          ]}
          {...register('medicationId')}
        />
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Batch number" error={errors.batchNumber?.message} {...register('batchNumber')} />
          <TextField label="Expiry date" type="date" error={errors.expiryDate?.message} {...register('expiryDate')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <TextField label="Quantity" type="number" step="any" min={0} error={errors.quantity?.message} {...register('quantity')} />
          <SelectField
            label="Unit"
            options={unitOptions.map((u) => ({ value: u, label: u }))}
            {...register('unit')}
          />
          <TextField label="Receipt date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Supplier reference" {...register('supplierRef')} />
          <TextField label="Reference no." {...register('referenceNo')} />
        </div>
        <TextField label="Notes" {...register('notes')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Receiving...' : 'Confirm receipt'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function IssueStockModal({
  open,
  medications,
  nearExpiryDays,
  onClose,
}: {
  open: boolean;
  medications: MedicationItem[];
  nearExpiryDays: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(issueMedicationStockSchema),
    defaultValues: {
      medicationId: medications[0]?.id,
      movementDate: today,
      idempotencyKey: 'placeholder-key',
    },
  });

  const medId = Number(watch('medicationId') || 0);
  const selectedMed = medications.find((m) => m.id === medId);
  const batchesQuery = useQuery({
    queryKey: ['med-batches-for-issue', medId, nearExpiryDays],
    queryFn: () => poultryHealthService.listMedicationBatches(medId, nearExpiryDays),
    enabled: open && medId > 0,
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      const k = crypto.randomUUID();
      setIdemKey(k);
      reset({
        medicationId: medications[0]?.id,
        batchId: undefined,
        quantity: undefined,
        unit: medications[0]?.baseUnit,
        movementDate: today,
        referenceNo: '',
        reason: '',
        notes: '',
        idempotencyKey: k,
      });
    }
  }, [open, medications, reset, today]);

  useEffect(() => {
    if (selectedMed) setValue('unit', selectedMed.baseUnit);
  }, [selectedMed, setValue]);

  const batches = (batchesQuery.data ?? []).filter((b) => b.currentQuantityUnits > 0);
  const unitOptions = selectedMed ? compatibleUnitsFor(selectedMed.baseUnit) : MEDICATION_BASE_UNITS;

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof issueMedicationStockSchema.parse>) =>
      poultryHealthService.issueMedicationStock({ ...d, idempotencyKey: idemKey }),
    onSuccess: () => {
      toast.show('Medication stock issued');
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-movements'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not issue stock.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Issue medication stock">
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <SelectField
          label="Medication"
          error={errors.medicationId?.message}
          options={[
            { value: '', label: 'Select medication' },
            ...medications.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name} (${m.usableStockUnits} ${m.baseUnit})` })),
          ]}
          {...register('medicationId')}
        />
        <SelectField
          label="Batch"
          error={errors.batchId?.message}
          options={[
            { value: '', label: batchesQuery.isLoading ? 'Loading batches...' : 'Select batch' },
            ...batches.map((b) => ({
              value: String(b.id),
              label: `${b.batchNumber} · ${formatNumber(b.currentQuantityUnits)} ${b.baseUnit ?? ''} · exp ${formatDate(b.expiryDate)} (${BATCH_STATUS_LABEL[b.batchStatus]})`,
            })),
          ]}
          {...register('batchId')}
        />
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <TextField label="Quantity" type="number" step="any" min={0} error={errors.quantity?.message} {...register('quantity')} />
          <SelectField label="Unit" options={unitOptions.map((u) => ({ value: u, label: u }))} {...register('unit')} />
          <TextField label="Issue date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        </div>
        <TextField label="Reason (inventory issue only)" placeholder="e.g. Issued to poultry store" error={errors.reason?.message} {...register('reason')} />
        <TextField label="Notes" {...register('notes')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Issuing...' : 'Confirm issue'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustStockModal({
  open,
  medications,
  nearExpiryDays,
  onClose,
}: {
  open: boolean;
  medications: MedicationItem[];
  nearExpiryDays: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(adjustMedicationStockSchema),
    defaultValues: {
      medicationId: medications[0]?.id,
      direction: 'POSITIVE' as const,
      movementDate: today,
      idempotencyKey: 'placeholder-key',
    },
  });

  const medId = Number(watch('medicationId') || 0);
  const selectedMed = medications.find((m) => m.id === medId);
  const batchesQuery = useQuery({
    queryKey: ['med-batches-for-adjust', medId, nearExpiryDays],
    queryFn: () => poultryHealthService.listMedicationBatches(medId, nearExpiryDays),
    enabled: open && medId > 0,
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      const k = crypto.randomUUID();
      setIdemKey(k);
      reset({
        medicationId: medications[0]?.id,
        batchId: undefined,
        direction: 'POSITIVE',
        quantity: undefined,
        unit: medications[0]?.baseUnit,
        movementDate: today,
        reason: '',
        notes: '',
        idempotencyKey: k,
      });
    }
  }, [open, medications, reset, today]);

  useEffect(() => {
    if (selectedMed) setValue('unit', selectedMed.baseUnit);
  }, [selectedMed, setValue]);

  const unitOptions = selectedMed ? compatibleUnitsFor(selectedMed.baseUnit) : MEDICATION_BASE_UNITS;

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof adjustMedicationStockSchema.parse>) =>
      poultryHealthService.adjustMedicationStock({ ...d, idempotencyKey: idemKey }),
    onSuccess: () => {
      toast.show('Stock adjustment recorded');
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-movements'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not adjust stock.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Adjust medication stock">
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <SelectField
          label="Medication"
          error={errors.medicationId?.message}
          options={[
            { value: '', label: 'Select medication' },
            ...medications.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name}` })),
          ]}
          {...register('medicationId')}
        />
        <SelectField
          label="Batch"
          error={errors.batchId?.message}
          options={[
            { value: '', label: batchesQuery.isLoading ? 'Loading batches...' : 'Select batch' },
            ...(batchesQuery.data ?? []).map((b) => ({
              value: String(b.id),
              label: `${b.batchNumber} · ${formatNumber(b.currentQuantityUnits)} ${b.baseUnit ?? ''}`,
            })),
          ]}
          {...register('batchId')}
        />
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <SelectField
            label="Direction"
            options={[
              { value: 'POSITIVE', label: 'Positive (+)' },
              { value: 'NEGATIVE', label: 'Negative (-)' },
            ]}
            {...register('direction')}
          />
          <TextField label="Quantity" type="number" step="any" min={0} error={errors.quantity?.message} {...register('quantity')} />
          <SelectField label="Unit" options={unitOptions.map((u) => ({ value: u, label: u }))} {...register('unit')} />
        </div>
        <TextField label="Adjustment date" type="date" error={errors.movementDate?.message} {...register('movementDate')} />
        <TextField label="Reason" placeholder="Required audit reason" error={errors.reason?.message} {...register('reason')} />
        <TextField label="Notes" {...register('notes')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Confirm adjustment'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ReverseMovementModal({
  movement,
  onClose,
}: {
  movement: MedicationStockMovementItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(reverseMedicationMovementSchema),
    defaultValues: { reason: '', idempotencyKey: 'placeholder-key' },
  });

  useEffect(() => {
    if (movement) {
      setErr(null);
      const k = crypto.randomUUID();
      setIdemKey(k);
      reset({ reason: '', notes: '', idempotencyKey: k });
    }
  }, [movement, reset]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof reverseMedicationMovementSchema.parse>) =>
      poultryHealthService.reverseMedicationMovement(movement!.id, { ...d, idempotencyKey: idemKey }),
    onSuccess: () => {
      toast.show('Stock movement reversed');
      void queryClient.invalidateQueries({ queryKey: ['medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-movements'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not reverse movement.'),
  });

  return (
    <Modal open={movement !== null} onClose={onClose} title="Reverse stock movement">
      {movement && (
        <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
          {err && (
            <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
              {err}
            </p>
          )}
          <p className="text-body-md text-ink">
            Reversing <strong>{MEDICATION_MOVEMENT_LABEL[movement.movementType]}</strong> on{' '}
            <strong>{movement.medicationCode}</strong> ({movement.quantityDeltaUnits > 0 ? '+' : ''}
            {formatNumber(movement.quantityDeltaUnits)} {movement.baseUnit}).
          </p>
          <TextField label="Reason for reversal" error={errors.reason?.message} {...register('reason')} />
          <TextField label="Notes" {...register('notes')} />
          <div className="flex justify-end gap-sm pt-sm">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? 'Reversing...' : 'Confirm reversal'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
