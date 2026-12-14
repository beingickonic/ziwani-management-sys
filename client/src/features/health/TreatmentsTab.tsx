import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TREATMENT_STATUSES,
  createTreatmentSchema,
  recordTreatmentAdministrationSchema,
  updateTreatmentSchema,
  type CreateTreatmentInput,
  type FlockItem,
  type HealthIncidentItem,
  type MedicationBaseUnit,
  type MedicationItem,
  type RecordTreatmentAdministrationInput,
  type TreatmentItem,
  type TreatmentStatus,
  type UpdateTreatmentInput,
} from '@ziwani/shared';
import { Plus, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { flocksService } from '../../services/flocks';
import { poultryHealthService } from '../../services/poultryHealth';
import {
  TREATMENT_LIFECYCLE_LABEL,
  TREATMENT_STATUS_LABEL,
  TREATMENT_STATUS_TONE,
} from './healthLabels';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function compatibleUnitsFor(baseUnit: MedicationBaseUnit): MedicationBaseUnit[] {
  if (baseUnit === 'ML' || baseUnit === 'L') return ['ML', 'L'];
  if (baseUnit === 'MG' || baseUnit === 'G' || baseUnit === 'KG') return ['MG', 'G', 'KG'];
  return [baseUnit];
}

export function TreatmentsTab({ canManage, flocks }: { canManage: boolean; flocks: FlockItem[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [flockIdFilter, setFlockIdFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<TreatmentStatus | ''>('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [sortBy, setSortBy] = useState<'startDate' | 'createdAt' | 'reference' | 'status'>('startDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const treatmentsQuery = useQuery({
    queryKey: [
      'poultry-health-treatments',
      search,
      flockIdFilter,
      statusFilter,
      fromFilter,
      toFilter,
      sortBy,
      sortDir,
      page,
    ],
    queryFn: () =>
      poultryHealthService.listTreatments({
        search: search || undefined,
        flockId: flockIdFilter ? Number(flockIdFilter) : undefined,
        status: statusFilter || undefined,
        from: fromFilter || undefined,
        to: toFilter || undefined,
        sortBy,
        sortDir,
        page,
        pageSize: 15,
      }),
  });

  const allFlocksQuery = useQuery({
    queryKey: ['all-flocks-for-treatments-filter'],
    queryFn: () => flocksService.list({ pageSize: 100 }),
  });

  const medsQuery = useQuery({
    queryKey: ['medications-for-treatments'],
    queryFn: () => poultryHealthService.listMedications({ isActive: true }),
    enabled: canManage,
  });

  const incidentsQuery = useQuery({
    queryKey: ['incidents-for-treatments'],
    queryFn: () => poultryHealthService.listIncidents({ pageSize: 100 }),
    enabled: canManage,
  });

  const rows = treatmentsQuery.data?.items ?? [];
  const total = treatmentsQuery.data?.total ?? 0;
  const pageSize = treatmentsQuery.data?.pageSize ?? 15;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const filterFlocks = allFlocksQuery.data?.items ?? flocks;

  const columns: Column<TreatmentItem>[] = [
    { key: 'reference', header: 'Reference', primary: true, render: (r) => r.reference },
    { key: 'startDate', header: 'Start date', render: (r) => formatDate(r.startDate) },
    { key: 'flock', header: 'Flock', render: (r) => `${r.flockReference} (${r.houseCode})` },
    { key: 'medication', header: 'Medication', render: (r) => `${r.medicationCode} — ${r.medicationName}` },
    { key: 'reason', header: 'Reason', render: (r) => r.reason },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusDot tone={TREATMENT_STATUS_TONE[r.status]} label={TREATMENT_STATUS_LABEL[r.status]} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <Button variant="secondary" onClick={() => setSelectedId(r.id)}>
          View
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-lg">
      <Panel
        title="Treatment plans"
        action={
          <div className="flex flex-wrap gap-sm">
            <Button
              variant="secondary"
              onClick={() => void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatments'] })}
            >
              <RefreshCw className="mr-xs h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
            {canManage && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
                New treatment plan
              </Button>
            )}
          </div>
        }
      >
        <p className="mb-md text-body-sm text-ink-muted">
          Veterinary-authorized treatment plans per flock. Creating or completing a plan does not deduct medication stock or record administration.
        </p>

        <div className="mb-md grid gap-sm sm:grid-cols-2 lg:grid-cols-6">
          <TextField
            label="Search"
            placeholder="Ref, reason, vet, medication..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Flock"
            value={flockIdFilter}
            onChange={(e) => {
              setFlockIdFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All flocks' },
              ...filterFlocks.map((f) => ({ value: String(f.id), label: `${f.reference} (${f.houseCode})` })),
            ]}
          />
          <SelectField
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as TreatmentStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All statuses' },
              ...TREATMENT_STATUSES.map((s) => ({ value: s, label: TREATMENT_STATUS_LABEL[s] })),
            ]}
          />
          <TextField
            label="Start from"
            type="date"
            value={fromFilter}
            onChange={(e) => {
              setFromFilter(e.target.value);
              setPage(1);
            }}
          />
          <TextField
            label="Start to"
            type="date"
            value={toFilter}
            onChange={(e) => {
              setToFilter(e.target.value);
              setPage(1);
            }}
          />
          <SelectField
            label="Sort"
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [b, d] = e.target.value.split(':') as ['startDate' | 'createdAt' | 'reference' | 'status', 'asc' | 'desc'];
              setSortBy(b);
              setSortDir(d);
              setPage(1);
            }}
            options={[
              { value: 'startDate:desc', label: 'Start date (newest)' },
              { value: 'startDate:asc', label: 'Start date (oldest)' },
              { value: 'createdAt:desc', label: 'Created (newest)' },
              { value: 'reference:asc', label: 'Reference (A-Z)' },
              { value: 'status:asc', label: 'Status' },
            ]}
          />
        </div>

        {treatmentsQuery.isLoading ? (
          <div className="space-y-sm py-md" aria-busy="true" aria-label="Loading treatments">
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
          </div>
        ) : treatmentsQuery.isError ? (
          <div className="space-y-sm rounded-control border border-brick/40 bg-brick/5 p-md">
            <p role="alert" className="text-body-md text-brick-text">
              {treatmentsQuery.error instanceof ApiError ? treatmentsQuery.error.message : 'Could not load treatments.'}
            </p>
            <Button variant="secondary" onClick={() => void treatmentsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No treatment plans found"
            description="Create a veterinary-authorized treatment plan for an active flock, or adjust your filters."
          />
        ) : (
          <>
            <DataTable
              caption="Treatment plans"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
            />
            {totalPages > 1 && (
              <div className="mt-md flex items-center justify-between text-body-sm text-ink-muted">
                <span>
                  Page {formatNumber(page)} of {formatNumber(totalPages)} ({formatNumber(total)} total)
                </span>
                <div className="flex gap-sm">
                  <Button
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>

      {canManage && (
        <CreateTreatmentModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          flocks={flocks}
          medications={medsQuery.data ?? []}
          incidents={incidentsQuery.data?.items ?? []}
          onCreated={(t) => {
            toast.show(`Treatment plan ${t.reference} created.`, 'success');
            setCreateOpen(false);
          }}
        />
      )}

      <TreatmentDetailModal
        treatmentId={selectedId}
        onClose={() => setSelectedId(null)}
        canManage={canManage}
      />
    </div>
  );
}

interface CreateTreatmentFormValues {
  reference?: string;
  flockId: number;
  incidentId?: number;
  medicationId: number;
  reason: string;
  vetInstructionSource: string;
  prescribingVet?: string;
  startDate: string;
  endDate?: string;
  dosageInstructions: string;
  administrationMethod: string;
  frequency: string;
  status: 'PLANNED' | 'ACTIVE';
  notes?: string;
}

function CreateTreatmentModal({
  open,
  onClose,
  flocks,
  medications,
  incidents,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  flocks: FlockItem[];
  medications: MedicationItem[];
  incidents: HealthIncidentItem[];
  onCreated: (t: TreatmentItem) => void;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const form = useForm({
    resolver: zodResolver(createTreatmentSchema),
    defaultValues: {
      reference: '',
      flockId: flocks[0]?.id ?? 0,
      incidentId: undefined,
      medicationId: medications[0]?.id ?? 0,
      reason: '',
      vetInstructionSource: '',
      prescribingVet: '',
      startDate: todayIso(),
      endDate: undefined,
      dosageInstructions: '',
      administrationMethod: '',
      frequency: '',
      status: 'PLANNED',
      notes: '',
    },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      form.reset({
        reference: '',
        flockId: flocks[0]?.id ?? 0,
        incidentId: undefined,
        medicationId: medications[0]?.id ?? 0,
        reason: '',
        vetInstructionSource: '',
        prescribingVet: '',
        startDate: todayIso(),
        endDate: undefined,
        dosageInstructions: '',
        administrationMethod: '',
        frequency: '',
        status: 'PLANNED',
        notes: '',
      });
    }
  }, [open, flocks, medications, form]);

  const selectedFlockId = form.watch('flockId');
  const flockIncidents = useMemo(
    () => incidents.filter((inc) => inc.flockId === Number(selectedFlockId)),
    [incidents, selectedFlockId],
  );

  const mutation = useMutation({
    mutationFn: (values: CreateTreatmentInput) => poultryHealthService.createTreatment(values),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatments'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-summary'] });
      onCreated(created);
    },
    onError: (err) => {
      setServerError(err instanceof ApiError ? err.message : 'Could not create treatment plan.');
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="New treatment plan">
      <form
        onSubmit={form.handleSubmit((vals) => {
          setServerError(null);
          mutation.mutate({
            ...vals,
            reference: vals.reference || undefined,
            incidentId: vals.incidentId ? Number(vals.incidentId) : undefined,
            endDate: vals.endDate || undefined,
          });
        })}
        className="space-y-md"
      >
        <p className="rounded-control border border-border bg-paper-warm px-md py-sm text-body-sm text-ink-muted">
          Creating a treatment plan records the veterinary-authorized plan only. Medication stock is not deducted here.
        </p>

        {serverError && (
          <p role="alert" className="rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
            {serverError}
          </p>
        )}

        <div className="grid gap-md sm:grid-cols-2">
          <TextField
            label="Reference (optional)"
            placeholder="Auto-generated if blank"
            {...form.register('reference')}
            error={form.formState.errors.reference?.message}
          />
          <SelectField
            label="Initial status"
            {...form.register('status')}
            error={form.formState.errors.status?.message}
            options={[
              { value: 'PLANNED', label: 'Planned' },
              { value: 'ACTIVE', label: 'In progress' },
            ]}
          />
        </div>

        <div className="grid gap-md sm:grid-cols-2">
          <SelectField
            label="Active flock"
            {...form.register('flockId', { valueAsNumber: true })}
            error={form.formState.errors.flockId?.message}
            options={[
              { value: '0', label: 'Select active flock...' },
              ...flocks.map((f) => ({ value: String(f.id), label: `${f.reference} — ${f.name} (${f.houseCode})` })),
            ]}
          />

          <SelectField
            label="Medication"
            {...form.register('medicationId', { valueAsNumber: true })}
            error={form.formState.errors.medicationId?.message}
            options={[
              { value: '0', label: 'Select active medication...' },
              ...medications.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name} (${m.baseUnit})` })),
            ]}
          />
        </div>

        <SelectField
          label="Related health incident (optional)"
          {...form.register('incidentId', {
            setValueAs: (v) => (v === '' ? undefined : Number(v)),
          })}
          error={form.formState.errors.incidentId?.message}
          options={[
            { value: '', label: 'None' },
            ...flockIncidents.map((inc) => ({ value: String(inc.id), label: `${inc.reference} — ${inc.title}` })),
          ]}
        />

        <TextField
          label="Reason / condition"
          placeholder="e.g. Respiratory distress follow-up"
          {...form.register('reason')}
          error={form.formState.errors.reason?.message}
        />

        <div className="grid gap-md sm:grid-cols-2">
          <TextField
            label="Veterinary instruction source"
            placeholder="e.g. Dr. Kamau prescription #412 / Product label"
            {...form.register('vetInstructionSource')}
            error={form.formState.errors.vetInstructionSource?.message}
          />
          <TextField
            label="Prescribing veterinarian (optional)"
            placeholder="e.g. Dr. Kamau"
            {...form.register('prescribingVet')}
            error={form.formState.errors.prescribingVet?.message}
          />
        </div>

        <div className="grid gap-md sm:grid-cols-2">
          <TextField
            label="Start date"
            type="date"
            {...form.register('startDate')}
            error={form.formState.errors.startDate?.message}
          />
          <TextField
            label="Planned end date (optional)"
            type="date"
            {...form.register('endDate', {
              setValueAs: (v) => (v === '' ? undefined : v),
            })}
            error={form.formState.errors.endDate?.message}
          />
        </div>

        <div className="grid gap-md sm:grid-cols-3">
          <TextField
            label="Dosage instructions"
            placeholder="e.g. 1 ml per 2 L water"
            {...form.register('dosageInstructions')}
            error={form.formState.errors.dosageInstructions?.message}
          />
          <TextField
            label="Administration method"
            placeholder="e.g. Drinking water"
            {...form.register('administrationMethod')}
            error={form.formState.errors.administrationMethod?.message}
          />
          <TextField
            label="Frequency"
            placeholder="e.g. Once daily for 5 days"
            {...form.register('frequency')}
            error={form.formState.errors.frequency?.message}
          />
        </div>

        <TextField
          label="Notes (optional)"
          {...form.register('notes')}
          error={form.formState.errors.notes?.message}
        />

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Create treatment plan'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function TreatmentDetailModal({
  treatmentId,
  onClose,
  canManage,
}: {
  treatmentId: number | null;
  onClose: () => void;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [statusMode, setStatusMode] = useState<'ACTIVE' | 'COMPLETED' | 'DISCONTINUED' | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusEndDate, setStatusEndDate] = useState('');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['poultry-health-treatment', treatmentId],
    queryFn: () => poultryHealthService.getTreatment(treatmentId!),
    enabled: treatmentId !== null,
  });

  const t = detailQuery.data?.treatment;
  const events = detailQuery.data?.events ?? [];
  const administrations = detailQuery.data?.administrations ?? [];

  const editForm = useForm<UpdateTreatmentInput>({
    resolver: zodResolver(updateTreatmentSchema),
  });

  useEffect(() => {
    if (t) {
      setEditing(false);
      setStatusMode(null);
      setStatusReason('');
      setStatusEndDate(t.endDate ?? todayIso());
      setErrMsg(null);
      editForm.reset({
        reason: t.reason,
        vetInstructionSource: t.vetInstructionSource,
        prescribingVet: t.prescribingVet ?? '',
        startDate: t.startDate,
        endDate: t.endDate ?? undefined,
        dosageInstructions: t.dosageInstructions,
        administrationMethod: t.administrationMethod,
        frequency: t.frequency,
        notes: t.notes ?? '',
      });
    }
  }, [t, editForm]);

  const updateMutation = useMutation({
    mutationFn: (vals: UpdateTreatmentInput) => poultryHealthService.updateTreatment(t!.id, vals),
    onSuccess: () => {
      toast.show('Treatment plan updated.', 'success');
      setEditing(false);
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatment', treatmentId] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatments'] });
    },
    onError: (err) => {
      setErrMsg(err instanceof ApiError ? err.message : 'Could not update treatment plan.');
    },
  });

  const statusMutation = useMutation({
    mutationFn: () =>
      poultryHealthService.updateTreatmentStatus(t!.id, {
        status: statusMode!,
        statusReason: statusReason.trim() || undefined,
        endDate: statusEndDate || undefined,
      }),
    onSuccess: (updated) => {
      toast.show(`Treatment marked ${TREATMENT_STATUS_LABEL[updated.status]}.`, 'success');
      setStatusMode(null);
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatment', treatmentId] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatments'] });
    },
    onError: (err) => {
      setErrMsg(err instanceof ApiError ? err.message : 'Could not update treatment status.');
    },
  });

  const isTerminal = t?.status === 'COMPLETED' || t?.status === 'DISCONTINUED';

  return (
    <Modal
      open={treatmentId !== null}
      onClose={onClose}
      title={t ? `Treatment ${t.reference}` : 'Treatment details'}
    >
      {detailQuery.isLoading ? (
        <div className="space-y-sm py-md">
          <div className="h-6 w-1/2 animate-pulse rounded-control bg-paper-warm" />
          <div className="h-24 w-full animate-pulse rounded-control bg-paper-warm" />
        </div>
      ) : detailQuery.isError || !t ? (
        <p role="alert" className="text-body-md text-brick-text">
          {detailQuery.error instanceof ApiError ? detailQuery.error.message : 'Could not load treatment details.'}
        </p>
      ) : (
        <div className="space-y-lg">
          {errMsg && (
            <p role="alert" className="rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
              {errMsg}
            </p>
          )}

          <div className="grid gap-md rounded-control border border-border bg-paper-warm p-md sm:grid-cols-2">
            <div>
              <p className="text-label-sm text-ink-muted">Flock & house</p>
              <p className="text-body-md font-semibold text-ink">
                {t.flockReference} — {t.flockName} ({t.houseCode})
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Status</p>
              <div className="mt-xs">
                <StatusDot tone={TREATMENT_STATUS_TONE[t.status]} label={TREATMENT_STATUS_LABEL[t.status]} />
              </div>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Medication</p>
              <p className="text-body-md text-ink">
                {t.medicationCode} — {t.medicationName}
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Dates</p>
              <p className="text-body-md text-ink">
                {formatDate(t.startDate)}
                {t.endDate ? ` to ${formatDate(t.endDate)}` : ' (no end date)'}
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Related incident</p>
              <p className="text-body-md text-ink">
                {t.incidentReference ? `${t.incidentReference} — ${t.incidentTitle}` : 'None'}
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Created by</p>
              <p className="text-body-md text-ink">
                {t.recordedByName} on {formatDate(t.createdAt)}
              </p>
            </div>
          </div>

          {!editing ? (
            <div className="space-y-sm text-body-md">
              <div>
                <span className="font-semibold text-ink">Reason: </span>
                <span className="text-ink-muted">{t.reason}</span>
              </div>
              <div>
                <span className="font-semibold text-ink">Veterinary instructions: </span>
                <span className="text-ink-muted">
                  {t.vetInstructionSource}
                  {t.prescribingVet ? ` (${t.prescribingVet})` : ''}
                </span>
              </div>
              <div>
                <span className="font-semibold text-ink">Dosage / Method / Frequency: </span>
                <span className="text-ink-muted">
                  {t.dosageInstructions} · {t.administrationMethod} · {t.frequency}
                </span>
              </div>
              {t.statusReason && (
                <div>
                  <span className="font-semibold text-ink">Status reason: </span>
                  <span className="text-ink-muted">{t.statusReason}</span>
                </div>
              )}
              {t.notes && (
                <div>
                  <span className="font-semibold text-ink">Notes: </span>
                  <span className="text-ink-muted">{t.notes}</span>
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={editForm.handleSubmit((vals) => {
                setErrMsg(null);
                updateMutation.mutate({
                  ...vals,
                  prescribingVet: vals.prescribingVet || null,
                  endDate: vals.endDate || null,
                  notes: vals.notes || null,
                });
              })}
              className="space-y-md rounded-control border border-border p-md"
            >
              <TextField
                label="Reason"
                {...editForm.register('reason')}
                error={editForm.formState.errors.reason?.message}
              />
              <div className="grid gap-md sm:grid-cols-2">
                <TextField
                  label="Veterinary instruction source"
                  {...editForm.register('vetInstructionSource')}
                  error={editForm.formState.errors.vetInstructionSource?.message}
                />
                <TextField
                  label="Prescribing vet"
                  {...editForm.register('prescribingVet')}
                  error={editForm.formState.errors.prescribingVet?.message}
                />
              </div>
              <div className="grid gap-md sm:grid-cols-2">
                {t.status === 'PLANNED' && (
                  <TextField
                    label="Start date"
                    type="date"
                    {...editForm.register('startDate')}
                    error={editForm.formState.errors.startDate?.message}
                  />
                )}
                <TextField
                  label="Planned end date"
                  type="date"
                  {...editForm.register('endDate', {
                    setValueAs: (v) => (v === '' ? null : v),
                  })}
                  error={editForm.formState.errors.endDate?.message}
                />
              </div>
              <div className="grid gap-md sm:grid-cols-3">
                <TextField
                  label="Dosage instructions"
                  {...editForm.register('dosageInstructions')}
                  error={editForm.formState.errors.dosageInstructions?.message}
                />
                <TextField
                  label="Method"
                  {...editForm.register('administrationMethod')}
                  error={editForm.formState.errors.administrationMethod?.message}
                />
                <TextField
                  label="Frequency"
                  {...editForm.register('frequency')}
                  error={editForm.formState.errors.frequency?.message}
                />
              </div>
              <TextField label="Notes" {...editForm.register('notes')} />
              <div className="flex justify-end gap-sm">
                <Button type="button" variant="secondary" onClick={() => setEditing(false)}>
                  Cancel edit
                </Button>
                <Button type="submit" disabled={updateMutation.isPending}>
                  {updateMutation.isPending ? 'Saving...' : 'Save changes'}
                </Button>
              </div>
            </form>
          )}

          {canManage && !isTerminal && !editing && (
            <div className="flex flex-wrap gap-sm border-t border-border pt-md">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit plan
              </Button>
              {t.status === 'PLANNED' && (
                <Button
                  onClick={() => {
                    setStatusMode('ACTIVE');
                    setStatusReason('');
                  }}
                >
                  Start treatment (In progress)
                </Button>
              )}
              {t.status === 'ACTIVE' && (
                <>
                  <Button onClick={() => setAdminOpen(true)}>
                    Record administration
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStatusMode('COMPLETED');
                      setStatusReason('');
                    }}
                  >
                    Mark completed
                  </Button>
                </>
              )}
              <Button
                variant="secondary"
                onClick={() => {
                  setStatusMode('DISCONTINUED');
                  setStatusReason('');
                }}
              >
                Cancel treatment
              </Button>
            </div>
          )}

          {statusMode && (
            <div className="space-y-sm rounded-control border border-border bg-paper-warm p-md">
              <p className="text-label-md font-semibold text-ink">
                Confirm status change to {TREATMENT_STATUS_LABEL[statusMode]}
              </p>
              {statusMode === 'COMPLETED' && (
                <p className="text-body-sm text-ink-muted">
                  Completing a treatment plan marks the plan finished; it does not deduct medication stock or prove medication was administered.
                </p>
              )}
              <TextField
                label={statusMode === 'DISCONTINUED' ? 'Cancellation reason (required)' : 'Status note (optional)'}
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={statusMode === 'DISCONTINUED' ? 'Explain why this treatment is cancelled...' : 'Optional note...'}
              />
              {(statusMode === 'COMPLETED' || statusMode === 'DISCONTINUED') && (
                <TextField
                  label="End date"
                  type="date"
                  value={statusEndDate}
                  onChange={(e) => setStatusEndDate(e.target.value)}
                />
              )}
              <div className="flex justify-end gap-sm">
                <Button variant="secondary" onClick={() => setStatusMode(null)}>
                  Dismiss
                </Button>
                <Button
                  variant={statusMode === 'DISCONTINUED' ? 'accent' : 'primary'}
                  disabled={statusMutation.isPending}
                  onClick={() => {
                    setErrMsg(null);
                    statusMutation.mutate();
                  }}
                >
                  {statusMutation.isPending ? 'Updating...' : 'Confirm status'}
                </Button>
              </div>
            </div>
          )}

          <div className="space-y-sm border-t border-border pt-md">
            <h4 className="text-label-md font-semibold text-ink">Medication administrations ({formatNumber(administrations.length)})</h4>
            {administrations.length === 0 ? (
              <p className="text-body-sm text-ink-muted">
                No medication administrations recorded for this treatment yet.
              </p>
            ) : (
              <ul className="space-y-xs">
                {administrations.map((adm) => (
                  <li key={adm.id} className="rounded-control border border-border px-md py-sm text-body-sm">
                    <div className="flex flex-wrap items-center justify-between gap-xs font-medium text-ink">
                      <span>
                        {adm.displayQuantity} {adm.displayUnit} ({adm.medicationCode}, batch {adm.batchNumber ?? '—'}) ·{' '}
                        {formatNumber(adm.birdsAdministered ?? 0)} birds
                      </span>
                      <span className="text-ink-muted">
                        {formatDate(adm.eventDate)} · {adm.administeredByName ?? adm.recordedByName}
                      </span>
                    </div>
                    <p className="mt-xs text-ink-muted">
                      {adm.administrationMethod ? `${adm.administrationMethod} · ` : ''}
                      Ledger movement #{adm.stockMovementId ?? '—'}
                      {adm.notes ? ` · ${adm.notes}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-sm border-t border-border pt-md">
            <h4 className="text-label-md font-semibold text-ink">Treatment history</h4>
            {events.length === 0 ? (
              <p className="text-body-sm text-ink-muted">No history events recorded yet.</p>
            ) : (
              <ul className="space-y-xs">
                {events.map((ev) => (
                  <li key={ev.id} className="rounded-control border border-border px-md py-sm text-body-sm">
                    <div className="flex flex-wrap items-center justify-between gap-xs font-medium text-ink">
                      <span>{TREATMENT_LIFECYCLE_LABEL[ev.action] ?? ev.action}</span>
                      <span className="text-ink-muted">
                        {formatDate(ev.createdAt)} · {ev.actorName}
                      </span>
                    </div>
                    {ev.detail && <p className="mt-xs text-ink-muted">{ev.detail}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {canManage && t && (
        <RecordAdministrationModal
          open={adminOpen}
          onClose={() => setAdminOpen(false)}
          treatment={t}
        />
      )}
    </Modal>
  );
}

function RecordAdministrationModal({
  open,
  onClose,
  treatment,
}: {
  open: boolean;
  onClose: () => void;
  treatment: TreatmentItem;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  const batchesQuery = useQuery({
    queryKey: ['medication-batches-for-admin', treatment.medicationId],
    queryFn: () => poultryHealthService.listMedicationBatches(treatment.medicationId),
    enabled: open,
  });

  const batches = batchesQuery.data ?? [];
  const unitOptions = compatibleUnitsFor(treatment.medicationBaseUnit).map((u) => ({ value: u, label: u }));

  const form = useForm({
    resolver: zodResolver(recordTreatmentAdministrationSchema),
    defaultValues: {
      eventDate: todayIso(),
      batchId: 0,
      quantity: 1,
      unit: treatment.medicationBaseUnit,
      birdsAdministered: 1,
      administrationMethod: treatment.administrationMethod,
      notes: '',
      idempotencyKey: idemKey,
    },
  });

  useEffect(() => {
    if (open) {
      const freshKey = crypto.randomUUID();
      setIdemKey(freshKey);
      setServerError(null);
      form.reset({
        eventDate: todayIso(),
        batchId: batches[0]?.id ?? 0,
        quantity: 1,
        unit: treatment.medicationBaseUnit,
        birdsAdministered: 1,
        administrationMethod: treatment.administrationMethod,
        notes: '',
        idempotencyKey: freshKey,
      });
    }
  }, [open, treatment, form]);

  useEffect(() => {
    if (open && batches.length > 0 && form.getValues('batchId') === 0) {
      const firstAvail = batches.find((b) => b.batchStatus !== 'EXPIRED' && b.currentQuantityUnits > 0) ?? batches[0];
      if (firstAvail) form.setValue('batchId', firstAvail.id);
    }
  }, [open, batches, form]);

  const mutation = useMutation({
    mutationFn: (values: RecordTreatmentAdministrationInput) =>
      poultryHealthService.recordTreatmentAdministration(treatment.id, values),
    onSuccess: (res) => {
      toast.show(
        res.deduplicated
          ? 'Duplicate submission detected; existing administration preserved.'
          : 'Medication administration recorded and stock deducted.',
        res.deduplicated ? 'info' : 'success',
      );
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-treatment', treatment.id] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-medications'] });
      void queryClient.invalidateQueries({ queryKey: ['medication-summary'] });
      onClose();
    },
    onError: (err) => {
      setServerError(err instanceof ApiError ? err.message : 'Could not record medication administration.');
    },
  });

  return (
    <Modal open={open} onClose={onClose} title={`Record administration — ${treatment.reference}`}>
      <form
        onSubmit={form.handleSubmit((vals) => {
          setServerError(null);
          mutation.mutate({
            ...vals,
            idempotencyKey: idemKey,
          });
        })}
        className="space-y-md"
      >
        <p className="rounded-control border border-border bg-paper-warm px-md py-sm text-body-sm text-ink-muted">
          Recording an administration atomically deducts batch & medication stock ({treatment.medicationCode} — {treatment.medicationName}) for flock {treatment.flockReference}.
        </p>

        {serverError && (
          <p role="alert" className="rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
            {serverError}
          </p>
        )}

        <SelectField
          label="Medication batch"
          {...form.register('batchId', { valueAsNumber: true })}
          error={form.formState.errors.batchId?.message}
          options={[
            { value: '0', label: batchesQuery.isLoading ? 'Loading batches...' : 'Select batch...' },
            ...batches.map((b) => ({
              value: String(b.id),
              label: `${b.batchNumber} · Avail: ${formatNumber(b.currentQuantityUnits)} ${treatment.medicationBaseUnit} · Exp: ${formatDate(b.expiryDate)} (${b.batchStatus})`,
            })),
          ]}
        />

        <div className="grid gap-md sm:grid-cols-3">
          <TextField
            label="Quantity administered"
            type="number"
            step="any"
            {...form.register('quantity', { valueAsNumber: true })}
            error={form.formState.errors.quantity?.message}
          />
          <SelectField
            label="Unit"
            {...form.register('unit')}
            error={form.formState.errors.unit?.message}
            options={unitOptions}
          />
          <TextField
            label="Birds administered"
            type="number"
            {...form.register('birdsAdministered', { valueAsNumber: true })}
            error={form.formState.errors.birdsAdministered?.message}
          />
        </div>

        <div className="grid gap-md sm:grid-cols-2">
          <TextField
            label="Administration date"
            type="date"
            {...form.register('eventDate')}
            error={form.formState.errors.eventDate?.message}
          />
          <TextField
            label="Administration method"
            {...form.register('administrationMethod')}
            error={form.formState.errors.administrationMethod?.message}
          />
        </div>

        <TextField
          label="Notes (optional)"
          {...form.register('notes')}
          error={form.formState.errors.notes?.message}
        />

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Recording...' : 'Record administration'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
