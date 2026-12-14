import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  WITHDRAWAL_RESTRICTION_TYPES,
  WITHDRAWAL_STATUSES,
  calculateWithdrawalEndDate,
  type AmendWithdrawalRestrictionInput,
  type ClearWithdrawalRestrictionInput,
  type CreateWithdrawalRestrictionInput,
  type FlockItem,
  type TreatmentAdministrationItem,
  type TreatmentItem,
  type WithdrawalEligibilityResult,
  type WithdrawalRestrictionItem,
  type WithdrawalRestrictionType,
  type WithdrawalStatus,
} from '@ziwani/shared';
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
  WITHDRAWAL_STATUS_LABEL,
  WITHDRAWAL_STATUS_TONE,
  WITHDRAWAL_TYPE_LABEL,
} from './healthLabels';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(yyyyMmDd: string, days: number): string {
  const dt = new Date(`${yyyyMmDd}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function WithdrawalsTab({ canManage, flocks }: { canManage: boolean; flocks: FlockItem[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<WithdrawalRestrictionType | ''>('');
  const [statusFilter, setStatusFilter] = useState<WithdrawalStatus | ''>('');
  const [flockIdFilter, setFlockIdFilter] = useState('');
  const [medIdFilter, setMedIdFilter] = useState('');
  const [activeOnDate, setActiveOnDate] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Authoritative eligibility checker state
  const [eligFlockId, setEligFlockId] = useState<string>('');
  const [eligType, setEligType] = useState<WithdrawalRestrictionType>('EGG');
  const [eligDate, setEligDate] = useState<string>(todayIso());
  const [eligResult, setEligResult] = useState<WithdrawalEligibilityResult | null>(null);
  const [eligError, setEligError] = useState<string | null>(null);

  const allFlocksQuery = useQuery({
    queryKey: ['all-flocks-for-withdrawals'],
    queryFn: () => flocksService.list({ pageSize: 100 }),
  });

  const allMedsQuery = useQuery({
    queryKey: ['all-meds-for-withdrawals'],
    queryFn: () => poultryHealthService.listMedications({}),
  });

  const overviewQuery = useQuery({
    queryKey: ['poultry-health-withdrawals-overview'],
    queryFn: () => poultryHealthService.listWithdrawals({ page: 1, pageSize: 100 }),
  });

  const listQuery = useQuery({
    queryKey: [
      'poultry-health-withdrawals',
      typeFilter,
      statusFilter,
      flockIdFilter,
      medIdFilter,
      activeOnDate,
      page,
    ],
    queryFn: () =>
      poultryHealthService.listWithdrawals({
        restrictionType: typeFilter || undefined,
        status: statusFilter || undefined,
        flockId: flockIdFilter ? Number(flockIdFilter) : undefined,
        medicationId: medIdFilter ? Number(medIdFilter) : undefined,
        activeOnDate: activeOnDate || undefined,
        page,
        pageSize: 15,
      }),
  });

  const eligMutation = useMutation({
    mutationFn: () =>
      poultryHealthService.checkWithdrawalEligibility({
        flockId: Number(eligFlockId),
        restrictionType: eligType,
        checkDate: eligDate,
      }),
    onSuccess: (res) => {
      setEligError(null);
      setEligResult(res);
    },
    onError: (err) => {
      setEligResult(null);
      setEligError(err instanceof ApiError ? err.message : 'Could not check eligibility.');
    },
  });

  const filterFlocks = allFlocksQuery.data?.items ?? flocks;
  const meds = allMedsQuery.data ?? [];

  useEffect(() => {
    if (!eligFlockId && filterFlocks.length > 0) {
      setEligFlockId(String(filterFlocks[0]!.id));
    }
  }, [eligFlockId, filterFlocks]);

  const overviewStats = useMemo(() => {
    const items = overviewQuery.data?.items ?? [];
    const today = todayIso();
    const soonCutoff = addDaysIso(today, 3);
    let activeEgg = 0;
    let activeMeat = 0;
    let expiringSoon = 0;
    let expiredActive = 0;
    let cleared = 0;
    let superseded = 0;

    for (const r of items) {
      if (r.status === 'CLEARED') cleared += 1;
      else if (r.status === 'SUPERSEDED') superseded += 1;
      else if (r.status === 'ACTIVE') {
        const end = r.restrictionEndDate;
        if (end && end < today) {
          expiredActive += 1;
        } else {
          if (r.restrictionType === 'EGG') activeEgg += 1;
          if (r.restrictionType === 'MEAT') activeMeat += 1;
          if (end && end <= soonCutoff) expiringSoon += 1;
        }
      }
    }
    return { activeEgg, activeMeat, expiringSoon, expiredActive, cleared, superseded };
  }, [overviewQuery.data]);

  const rawRows = listQuery.data?.items ?? [];
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawRows;
    return rawRows.filter(
      (r) =>
        r.flockReference.toLowerCase().includes(q) ||
        r.flockName.toLowerCase().includes(q) ||
        r.medicationCode.toLowerCase().includes(q) ||
        r.medicationName.toLowerCase().includes(q) ||
        (r.treatmentReference ?? '').toLowerCase().includes(q) ||
        r.instructionSource.toLowerCase().includes(q),
    );
  }, [rawRows, search]);

  const total = listQuery.data?.total ?? 0;
  const pageSize = listQuery.data?.pageSize ?? 15;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const today = todayIso();

  const columns: Column<WithdrawalRestrictionItem>[] = [
    { key: 'flock', header: 'Flock', primary: true, render: (r) => `${r.flockReference} — ${r.flockName}` },
    { key: 'type', header: 'Category', render: (r) => WITHDRAWAL_TYPE_LABEL[r.restrictionType] },
    { key: 'medication', header: 'Medication', render: (r) => `${r.medicationCode} — ${r.medicationName}` },
    {
      key: 'treatment',
      header: 'Treatment / Admin',
      render: (r) => `${r.treatmentReference ?? '—'} (#${r.administrationId ?? '—'})`,
    },
    { key: 'startDate', header: 'Start date', render: (r) => formatDate(r.startDate) },
    { key: 'days', header: 'Duration', render: (r) => `${formatNumber(r.withdrawalDays)} d` },
    {
      key: 'endDate',
      header: 'End date (inclusive)',
      render: (r) => (r.restrictionEndDate ? formatDate(r.restrictionEndDate) : '—'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const isExpired = r.status === 'ACTIVE' && r.restrictionEndDate !== null && r.restrictionEndDate < today;
        return (
          <StatusDot
            tone={isExpired ? 'grey' : WITHDRAWAL_STATUS_TONE[r.status]}
            label={isExpired ? 'Active (Expired)' : WITHDRAWAL_STATUS_LABEL[r.status]}
          />
        );
      },
    },
    { key: 'responsible', header: 'Recorded by', render: (r) => r.responsibleUserName },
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
      {/* Overview KPIs */}
      <div className="grid gap-md sm:grid-cols-2 lg:grid-cols-6">
        <Panel>
          <p className="text-label-sm text-ink-muted">Active egg</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.activeEgg)}</p>
        </Panel>
        <Panel>
          <p className="text-label-sm text-ink-muted">Active meat</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.activeMeat)}</p>
        </Panel>
        <Panel>
          <p className="text-label-sm text-ink-muted">Expiring (3d)</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.expiringSoon)}</p>
        </Panel>
        <Panel>
          <p className="text-label-sm text-ink-muted">Expired (active)</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.expiredActive)}</p>
        </Panel>
        <Panel>
          <p className="text-label-sm text-ink-muted">Cleared</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.cleared)}</p>
        </Panel>
        <Panel>
          <p className="text-label-sm text-ink-muted">Superseded</p>
          <p className="mt-xs text-page-title font-bold tabular-nums text-ink">{formatNumber(overviewStats.superseded)}</p>
        </Panel>
      </div>

      {/* Authoritative Eligibility Checker */}
      <Panel title="Flock withdrawal eligibility checker">
        <p className="mb-md text-body-sm text-ink-muted">
          Queries the authoritative server eligibility endpoint. Egg and meat restrictions are evaluated independently.
        </p>
        <div className="grid gap-sm sm:grid-cols-4 sm:items-end">
          <SelectField
            label="Flock"
            value={eligFlockId}
            onChange={(e) => setEligFlockId(e.target.value)}
            options={[
              { value: '', label: 'Select flock...' },
              ...filterFlocks.map((f) => ({ value: String(f.id), label: `${f.reference} — ${f.name}` })),
            ]}
          />
          <SelectField
            label="Category"
            value={eligType}
            onChange={(e) => setEligType(e.target.value as WithdrawalRestrictionType)}
            options={WITHDRAWAL_RESTRICTION_TYPES.map((t) => ({ value: t, label: WITHDRAWAL_TYPE_LABEL[t] }))}
          />
          <TextField
            label="Check date"
            type="date"
            value={eligDate}
            onChange={(e) => setEligDate(e.target.value)}
          />
          <Button
            disabled={!eligFlockId || !eligDate || eligMutation.isPending}
            onClick={() => eligMutation.mutate()}
          >
            <ShieldCheck className="mr-xs h-4 w-4" aria-hidden="true" />
            {eligMutation.isPending ? 'Checking...' : 'Check eligibility'}
          </Button>
        </div>

        {eligError && (
          <p role="alert" className="mt-md rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
            {eligError}
          </p>
        )}

        {eligResult && (
          <div
            className={`mt-md rounded-control border p-md ${
              eligResult.eligible ? 'border-field/40 bg-field/5' : 'border-brick/40 bg-brick/5'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-sm">
              <StatusDot
                tone={eligResult.eligible ? 'green' : 'brick'}
                label={eligResult.eligible ? 'Eligible' : 'Restricted'}
              />
              <span className="text-body-sm text-ink-muted">
                {eligResult.flockReference} · {WITHDRAWAL_TYPE_LABEL[eligResult.restrictionType]} · {formatDate(eligResult.checkDate)}
              </span>
            </div>
            <p className="mt-sm text-body-md text-ink">{eligResult.explanation}</p>
            {eligResult.blockingRestrictions.length > 0 && (
              <ul className="mt-sm space-y-xs">
                {eligResult.blockingRestrictions.map((b) => (
                  <li key={b.id} className="rounded-control border border-border bg-white px-md py-sm text-body-sm">
                    <div className="font-medium text-ink">
                      {b.medicationCode} — {b.medicationName} (Admin #{b.administrationId ?? '—'})
                    </div>
                    <div className="text-ink-muted">
                      Restricted {formatDate(b.startDate)} through {b.restrictionEndDate ? formatDate(b.restrictionEndDate) : '—'} (inclusive). Eligible starting{' '}
                      {b.restrictionEndDate ? formatDate(addDaysIso(b.restrictionEndDate, 1)) : '—'}.
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Panel>

      {/* Restriction Directory */}
      <Panel
        title="Withdrawal restrictions"
        action={
          <div className="flex flex-wrap gap-sm">
            <Button
              variant="secondary"
              onClick={() => {
                void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals'] });
                void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals-overview'] });
              }}
            >
              <RefreshCw className="mr-xs h-4 w-4" aria-hidden="true" />
              Refresh
            </Button>
            {canManage && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
                New withdrawal restriction
              </Button>
            )}
          </div>
        }
      >
        <div className="mb-md grid gap-sm sm:grid-cols-2 lg:grid-cols-6">
          <TextField
            label="Search"
            placeholder="Flock, med, treatment, source..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SelectField
            label="Category"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as WithdrawalRestrictionType | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All categories' },
              ...WITHDRAWAL_RESTRICTION_TYPES.map((t) => ({ value: t, label: WITHDRAWAL_TYPE_LABEL[t] })),
            ]}
          />
          <SelectField
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as WithdrawalStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All statuses' },
              ...WITHDRAWAL_STATUSES.map((s) => ({ value: s, label: WITHDRAWAL_STATUS_LABEL[s] })),
            ]}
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
            label="Medication"
            value={medIdFilter}
            onChange={(e) => {
              setMedIdFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All medications' },
              ...meds.map((m) => ({ value: String(m.id), label: `${m.code} — ${m.name}` })),
            ]}
          />
          <TextField
            label="Active on date"
            type="date"
            value={activeOnDate}
            onChange={(e) => {
              setActiveOnDate(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {listQuery.isLoading ? (
          <div className="space-y-sm py-md" aria-busy="true" aria-label="Loading withdrawal restrictions">
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
            <div className="h-10 w-full animate-pulse rounded-control bg-paper-warm" />
          </div>
        ) : listQuery.isError ? (
          <div className="space-y-sm rounded-control border border-brick/40 bg-brick/5 p-md">
            <p role="alert" className="text-body-md text-brick-text">
              {listQuery.error instanceof ApiError
                ? listQuery.error.message
                : 'Could not load withdrawal restrictions.'}
            </p>
            <Button variant="secondary" onClick={() => void listQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : filteredRows.length === 0 ? (
          <EmptyState
            title="No withdrawal restrictions found"
            description="Record veterinary-approved egg or meat withdrawal restrictions linked to medication administrations."
          />
        ) : (
          <>
            <DataTable
              caption="Withdrawal restrictions"
              columns={columns}
              rows={filteredRows}
              rowKey={(r) => r.id}
            />
            {totalPages > 1 && (
              <div className="mt-md flex items-center justify-between text-body-sm text-ink-muted">
                <span>
                  Page {formatNumber(page)} of {formatNumber(totalPages)} ({formatNumber(total)} total)
                </span>
                <div className="flex gap-sm">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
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
        <CreateWithdrawalModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(msg, tone) => {
            toast.show(msg, tone);
            setCreateOpen(false);
          }}
        />
      )}

      <WithdrawalDetailModal
        restrictionId={selectedId}
        onSelectId={setSelectedId}
        onClose={() => setSelectedId(null)}
        canManage={canManage}
      />
    </div>
  );
}

function CreateWithdrawalModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (message: string, tone: 'success' | 'info') => void;
}) {
  const queryClient = useQueryClient();
  const [treatmentId, setTreatmentId] = useState<string>('');
  const [administrationId, setAdministrationId] = useState<string>('');
  const [includeEgg, setIncludeEgg] = useState(false);
  const [includeMeat, setIncludeMeat] = useState(false);
  const [eggDays, setEggDays] = useState('0');
  const [meatDays, setMeatDays] = useState('0');
  const [instructionSource, setInstructionSource] = useState('');
  const [prescribingVet, setPrescribingVet] = useState('');
  const [vetInstructions, setVetInstructions] = useState('');
  const [notes, setNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const treatmentsQuery = useQuery({
    queryKey: ['treatments-for-withdrawals'],
    queryFn: () => poultryHealthService.listTreatments({ pageSize: 100 }),
    enabled: open,
  });

  const adminsQuery = useQuery({
    queryKey: ['administrations-for-withdrawal', treatmentId],
    queryFn: () => poultryHealthService.listTreatmentAdministrations(Number(treatmentId)),
    enabled: open && Boolean(treatmentId),
  });

  const treatments: TreatmentItem[] = treatmentsQuery.data?.items ?? [];
  const selectedTreatment = treatments.find((t) => String(t.id) === treatmentId) ?? null;
  const admins: TreatmentAdministrationItem[] = adminsQuery.data ?? [];
  const selectedAdmin = admins.find((a) => String(a.id) === administrationId) ?? null;

  useEffect(() => {
    if (open) {
      setTreatmentId('');
      setAdministrationId('');
      setIncludeEgg(false);
      setIncludeMeat(false);
      setEggDays('0');
      setMeatDays('0');
      setInstructionSource('');
      setPrescribingVet('');
      setVetInstructions('');
      setNotes('');
      setConfirming(false);
      setServerError(null);
    }
  }, [open]);

  const mutation = useMutation({
    mutationFn: (payload: CreateWithdrawalRestrictionInput) => poultryHealthService.createWithdrawals(payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals-overview'] });
      if (res.zeroDaySkipped) {
        onCreated('Zero-day withdrawal creates no active restriction record.', 'info');
      } else {
        onCreated(`Created ${res.restrictions.length} withdrawal restriction(s).`, 'success');
      }
    },
    onError: (err) => {
      setConfirming(false);
      setServerError(err instanceof ApiError ? err.message : 'Could not create withdrawal restriction.');
    },
  });

  function validateBeforeConfirm(): CreateWithdrawalRestrictionInput | null {
    setServerError(null);
    if (!selectedTreatment || !selectedAdmin) {
      setServerError('Select a treatment and a recorded medication administration.');
      return null;
    }
    if (!includeEgg && !includeMeat) {
      setServerError('Select at least one restriction category: Egg withdrawal or Meat withdrawal.');
      return null;
    }
    const parsedEgg = includeEgg ? Number(eggDays) : undefined;
    const parsedMeat = includeMeat ? Number(meatDays) : undefined;
    if (
      (parsedEgg !== undefined && (!Number.isInteger(parsedEgg) || parsedEgg < 0 || parsedEgg > 365)) ||
      (parsedMeat !== undefined && (!Number.isInteger(parsedMeat) || parsedMeat < 0 || parsedMeat > 365))
    ) {
      setServerError('Withdrawal days must be whole integers between 0 and 365.');
      return null;
    }
    if (instructionSource.trim().length < 3 || vetInstructions.trim().length < 3) {
      setServerError('Veterinary instruction source and withdrawal instructions are required.');
      return null;
    }

    if (includeEgg && !includeMeat) {
      return {
        flockId: selectedTreatment.flockId,
        treatmentId: selectedTreatment.id,
        administrationId: selectedAdmin.id,
        medicationId: selectedTreatment.medicationId,
        restrictionType: 'EGG',
        withdrawalDays: parsedEgg!,
        instructionSource: instructionSource.trim(),
        prescribingVet: prescribingVet.trim() || undefined,
        vetInstructions: vetInstructions.trim(),
        notes: notes.trim() || undefined,
      };
    }
    if (includeMeat && !includeEgg) {
      return {
        flockId: selectedTreatment.flockId,
        treatmentId: selectedTreatment.id,
        administrationId: selectedAdmin.id,
        medicationId: selectedTreatment.medicationId,
        restrictionType: 'MEAT',
        withdrawalDays: parsedMeat!,
        instructionSource: instructionSource.trim(),
        prescribingVet: prescribingVet.trim() || undefined,
        vetInstructions: vetInstructions.trim(),
        notes: notes.trim() || undefined,
      };
    }
    return {
      flockId: selectedTreatment.flockId,
      treatmentId: selectedTreatment.id,
      administrationId: selectedAdmin.id,
      medicationId: selectedTreatment.medicationId,
      eggWithdrawalDays: parsedEgg,
      meatWithdrawalDays: parsedMeat,
      instructionSource: instructionSource.trim(),
      prescribingVet: prescribingVet.trim() || undefined,
      vetInstructions: vetInstructions.trim(),
      notes: notes.trim() || undefined,
    };
  }

  const eggEndPreview =
    selectedAdmin && includeEgg && Number.isInteger(Number(eggDays)) && Number(eggDays) > 0
      ? calculateWithdrawalEndDate(selectedAdmin.eventDate, Number(eggDays))
      : null;
  const meatEndPreview =
    selectedAdmin && includeMeat && Number.isInteger(Number(meatDays)) && Number(meatDays) > 0
      ? calculateWithdrawalEndDate(selectedAdmin.eventDate, Number(meatDays))
      : null;

  return (
    <Modal open={open} onClose={onClose} title="New withdrawal restriction">
      <div className="space-y-md">
        <p className="rounded-control border border-border bg-paper-warm px-md py-sm text-body-sm text-ink-muted">
          Every restriction must link to an actual medication administration. The actual administration date determines the withdrawal start date, and zero-day withdrawal creates no active restriction.
        </p>

        {serverError && (
          <p role="alert" className="rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
            {serverError}
          </p>
        )}

        <SelectField
          label="Treatment"
          value={treatmentId}
          onChange={(e) => {
            setTreatmentId(e.target.value);
            setAdministrationId('');
            setConfirming(false);
          }}
          options={[
            { value: '', label: treatmentsQuery.isLoading ? 'Loading treatments...' : 'Select treatment...' },
            ...treatments.map((t) => ({
              value: String(t.id),
              label: `${t.reference} — ${t.flockReference} · ${t.medicationCode} (${t.status})`,
            })),
          ]}
        />

        <SelectField
          label="Medication administration"
          value={administrationId}
          disabled={!treatmentId}
          onChange={(e) => {
            setAdministrationId(e.target.value);
            setConfirming(false);
          }}
          options={[
            {
              value: '',
              label: !treatmentId
                ? 'Select a treatment first...'
                : adminsQuery.isLoading
                  ? 'Loading administrations...'
                  : 'Select administration...',
            },
            ...admins.map((a) => ({
              value: String(a.id),
              label: `#${a.id} · ${formatDate(a.eventDate)} · ${a.displayQuantity ?? ''} ${a.displayUnit ?? ''} · Batch ${a.batchNumber ?? '—'}`,
            })),
          ]}
        />

        {selectedTreatment && selectedAdmin && (
          <div className="grid gap-sm rounded-control border border-border bg-paper-warm p-md text-body-sm sm:grid-cols-2">
            <div>
              <span className="font-semibold text-ink">Flock: </span>
              {selectedTreatment.flockReference} — {selectedTreatment.flockName}
            </div>
            <div>
              <span className="font-semibold text-ink">Medication: </span>
              {selectedTreatment.medicationCode} — {selectedTreatment.medicationName}
            </div>
            <div>
              <span className="font-semibold text-ink">Batch: </span>
              {selectedAdmin.batchNumber ?? '—'}
            </div>
            <div>
              <span className="font-semibold text-ink">Start date (Admin date): </span>
              {formatDate(selectedAdmin.eventDate)}
            </div>
          </div>
        )}

        <div className="space-y-sm">
          <p className="text-label-md text-ink">Restriction categories (select explicitly)</p>
          <div className="flex flex-wrap gap-md">
            <label className="flex items-center gap-xs text-body-md text-ink">
              <input
                type="checkbox"
                checked={includeEgg}
                onChange={(e) => {
                  setIncludeEgg(e.target.checked);
                  setConfirming(false);
                }}
              />
              Egg withdrawal
            </label>
            <label className="flex items-center gap-xs text-body-md text-ink">
              <input
                type="checkbox"
                checked={includeMeat}
                onChange={(e) => {
                  setIncludeMeat(e.target.checked);
                  setConfirming(false);
                }}
              />
              Meat withdrawal
            </label>
          </div>
          <div className="grid gap-md sm:grid-cols-2">
            {includeEgg && (
              <TextField
                label="Egg withdrawal days"
                type="number"
                min={0}
                max={365}
                value={eggDays}
                onChange={(e) => {
                  setEggDays(e.target.value);
                  setConfirming(false);
                }}
              />
            )}
            {includeMeat && (
              <TextField
                label="Meat withdrawal days"
                type="number"
                min={0}
                max={365}
                value={meatDays}
                onChange={(e) => {
                  setMeatDays(e.target.value);
                  setConfirming(false);
                }}
              />
            )}
          </div>
        </div>

        <div className="grid gap-md sm:grid-cols-2">
          <TextField
            label="Veterinary instruction source"
            placeholder="e.g. Dr. Kamau Rx #301 / Product label"
            value={instructionSource}
            onChange={(e) => setInstructionSource(e.target.value)}
          />
          <TextField
            label="Prescribing vet (optional)"
            placeholder="e.g. Dr. Kamau"
            value={prescribingVet}
            onChange={(e) => setPrescribingVet(e.target.value)}
          />
        </div>

        <TextField
          label="Veterinary withdrawal instructions"
          placeholder="Documented withdrawal guidance..."
          value={vetInstructions}
          onChange={(e) => setVetInstructions(e.target.value)}
        />

        <TextField label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />

        {confirming && selectedAdmin && (
          <div className="rounded-control border border-pine/40 bg-pine/5 p-md text-body-sm">
            <p className="font-semibold text-ink">Confirmation summary</p>
            <p className="mt-xs text-ink-muted">
              Administration #{selectedAdmin.id} ({formatDate(selectedAdmin.eventDate)}):
              {includeEgg && ` Egg = ${eggDays} day(s)${eggEndPreview ? ` (inclusive end ${formatDate(eggEndPreview)})` : ' (no active restriction)'}.`}
              {includeMeat && ` Meat = ${meatDays} day(s)${meatEndPreview ? ` (inclusive end ${formatDate(meatEndPreview)})` : ' (no active restriction)'}.`}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {!confirming ? (
            <Button
              onClick={() => {
                const payload = validateBeforeConfirm();
                if (payload) setConfirming(true);
              }}
            >
              Review & confirm
            </Button>
          ) : (
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                const payload = validateBeforeConfirm();
                if (payload) mutation.mutate(payload);
              }}
            >
              {mutation.isPending ? 'Saving...' : 'Confirm & save'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function WithdrawalDetailModal({
  restrictionId,
  onSelectId,
  onClose,
  canManage,
}: {
  restrictionId: number | null;
  onSelectId: (id: number) => void;
  onClose: () => void;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<'view' | 'amend' | 'clear'>('view');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Amend state
  const [amendDays, setAmendDays] = useState('7');
  const [amendSource, setAmendSource] = useState('');
  const [amendVet, setAmendVet] = useState('');
  const [amendInstructions, setAmendInstructions] = useState('');
  const [amendReason, setAmendReason] = useState('');
  const [amendConfirmed, setAmendConfirmed] = useState(false);

  // Clear state
  const [clearReason, setClearReason] = useState('');
  const [clearEvidence, setClearEvidence] = useState('');
  const [clearConfirmed, setClearConfirmed] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['poultry-health-withdrawal', restrictionId],
    queryFn: () => poultryHealthService.getWithdrawal(restrictionId!),
    enabled: restrictionId !== null,
  });

  const r = detailQuery.data;

  useEffect(() => {
    if (r) {
      setMode('view');
      setErrMsg(null);
      setAmendDays(String(r.withdrawalDays || 1));
      setAmendSource(r.instructionSource);
      setAmendVet(r.prescribingVet ?? '');
      setAmendInstructions(r.vetInstructions ?? '');
      setAmendReason('');
      setAmendConfirmed(false);
      setClearReason('');
      setClearEvidence('');
      setClearConfirmed(false);
    }
  }, [r]);

  const amendMutation = useMutation({
    mutationFn: (vals: AmendWithdrawalRestrictionInput) => poultryHealthService.amendWithdrawal(r!.id, vals),
    onSuccess: (replacement) => {
      toast.show(`Restriction amended; replacement #${replacement.id} is now Active.`, 'success');
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawal', r!.id] });
      onSelectId(replacement.id);
    },
    onError: (err) => {
      setErrMsg(err instanceof ApiError ? err.message : 'Could not amend restriction.');
    },
  });

  const clearMutation = useMutation({
    mutationFn: (vals: ClearWithdrawalRestrictionInput) => poultryHealthService.clearWithdrawal(r!.id, vals),
    onSuccess: () => {
      toast.show('Withdrawal restriction cleared with veterinary evidence.', 'success');
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawals-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['poultry-health-withdrawal', r!.id] });
      setMode('view');
    },
    onError: (err) => {
      setErrMsg(err instanceof ApiError ? err.message : 'Could not clear restriction.');
    },
  });

  return (
    <Modal
      open={restrictionId !== null}
      onClose={onClose}
      title={r ? `${WITHDRAWAL_TYPE_LABEL[r.restrictionType]} #${r.id}` : 'Withdrawal restriction details'}
    >
      {detailQuery.isLoading ? (
        <div className="space-y-sm py-md">
          <div className="h-6 w-1/2 animate-pulse rounded-control bg-paper-warm" />
          <div className="h-24 w-full animate-pulse rounded-control bg-paper-warm" />
        </div>
      ) : detailQuery.isError || !r ? (
        <p role="alert" className="text-body-md text-brick-text">
          {detailQuery.error instanceof ApiError ? detailQuery.error.message : 'Could not load withdrawal restriction.'}
        </p>
      ) : (
        <div className="space-y-md">
          {errMsg && (
            <p role="alert" className="rounded-control border border-brick/40 bg-brick/5 px-md py-sm text-body-sm text-brick-text">
              {errMsg}
            </p>
          )}

          <div className="grid gap-md rounded-control border border-border bg-paper-warm p-md sm:grid-cols-2">
            <div>
              <p className="text-label-sm text-ink-muted">Flock</p>
              <p className="text-body-md font-semibold text-ink">
                {r.flockReference} — {r.flockName}
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Status</p>
              <div className="mt-xs">
                <StatusDot tone={WITHDRAWAL_STATUS_TONE[r.status]} label={WITHDRAWAL_STATUS_LABEL[r.status]} />
              </div>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Medication</p>
              <p className="text-body-md text-ink">
                {r.medicationCode} — {r.medicationName}
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Treatment & administration</p>
              <p className="text-body-md text-ink">
                {r.treatmentReference ?? '—'} · Admin #{r.administrationId ?? '—'} (
                {r.administrationDate ? formatDate(r.administrationDate) : '—'})
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Withdrawal window</p>
              <p className="text-body-md text-ink">
                {formatNumber(r.withdrawalDays)} days · {formatDate(r.startDate)} to{' '}
                {r.restrictionEndDate ? formatDate(r.restrictionEndDate) : '—'} (inclusive)
              </p>
            </div>
            <div>
              <p className="text-label-sm text-ink-muted">Recorded by</p>
              <p className="text-body-md text-ink">
                {r.recordedByName} on {formatDate(r.createdAt)}
              </p>
            </div>
          </div>

          <div className="space-y-xs text-body-md">
            <div>
              <span className="font-semibold text-ink">Veterinary source: </span>
              <span className="text-ink-muted">
                {r.instructionSource}
                {r.prescribingVet ? ` (${r.prescribingVet})` : ''}
              </span>
            </div>
            {r.vetInstructions && (
              <div>
                <span className="font-semibold text-ink">Instructions: </span>
                <span className="text-ink-muted">{r.vetInstructions}</span>
              </div>
            )}
            {r.supersedesRestrictionId && (
              <div>
                <span className="font-semibold text-ink">Supersedes: </span>
                <button
                  type="button"
                  className="text-pine underline"
                  onClick={() => onSelectId(r.supersedesRestrictionId!)}
                >
                  Restriction #{r.supersedesRestrictionId}
                </button>
                {r.amendmentReason ? ` — ${r.amendmentReason}` : ''}
              </div>
            )}
            {r.status === 'CLEARED' && (
              <div className="rounded-control border border-field/40 bg-field/5 p-sm text-body-sm">
                <p className="font-semibold text-ink">
                  Cleared by {r.clearedByName ?? '—'} on {r.clearedAt ? formatDate(r.clearedAt) : '—'}
                </p>
                <p className="text-ink-muted">Evidence: {r.clearanceEvidenceSource ?? '—'}</p>
                <p className="text-ink-muted">Reason: {r.clearanceReason ?? '—'}</p>
              </div>
            )}
          </div>

          {canManage && r.status === 'ACTIVE' && mode === 'view' && (
            <div className="flex flex-wrap gap-sm border-t border-border pt-md">
              <Button variant="secondary" onClick={() => setMode('amend')}>
                Amend restriction
              </Button>
              <Button onClick={() => setMode('clear')}>Clear restriction</Button>
            </div>
          )}

          {mode === 'amend' && (
            <div className="space-y-sm rounded-control border border-border bg-paper-warm p-md">
              <p className="text-label-md font-semibold text-ink">Amend restriction #{r.id}</p>
              <p className="text-body-sm text-ink-muted">
                Amending creates a replacement ACTIVE restriction and marks this record SUPERSEDED in history.
              </p>
              <div className="grid gap-sm sm:grid-cols-2">
                <TextField
                  label="Revised withdrawal days"
                  type="number"
                  min={1}
                  max={365}
                  value={amendDays}
                  onChange={(e) => setAmendDays(e.target.value)}
                />
                <TextField
                  label="Revised veterinary source"
                  value={amendSource}
                  onChange={(e) => setAmendSource(e.target.value)}
                />
              </div>
              <TextField
                label="Prescribing vet (optional)"
                value={amendVet}
                onChange={(e) => setAmendVet(e.target.value)}
              />
              <TextField
                label="Revised instructions"
                value={amendInstructions}
                onChange={(e) => setAmendInstructions(e.target.value)}
              />
              <TextField
                label="Amendment reason (required)"
                value={amendReason}
                onChange={(e) => setAmendReason(e.target.value)}
              />
              <label className="flex items-center gap-xs text-body-sm text-ink">
                <input
                  type="checkbox"
                  checked={amendConfirmed}
                  onChange={(e) => setAmendConfirmed(e.target.checked)}
                />
                I confirm this creates a replacement ACTIVE record and marks #{r.id} SUPERSEDED.
              </label>
              <div className="flex justify-end gap-sm">
                <Button variant="secondary" onClick={() => setMode('view')}>
                  Cancel
                </Button>
                <Button
                  disabled={!amendConfirmed || amendMutation.isPending}
                  onClick={() => {
                    setErrMsg(null);
                    amendMutation.mutate({
                      withdrawalDays: Number(amendDays),
                      instructionSource: amendSource.trim(),
                      prescribingVet: amendVet.trim() || undefined,
                      vetInstructions: amendInstructions.trim(),
                      amendmentReason: amendReason.trim(),
                    });
                  }}
                >
                  {amendMutation.isPending ? 'Amending...' : 'Confirm amendment'}
                </Button>
              </div>
            </div>
          )}

          {mode === 'clear' && (
            <div className="space-y-sm rounded-control border border-border bg-paper-warm p-md">
              <p className="text-label-md font-semibold text-ink">Clear restriction #{r.id}</p>
              <TextField
                label="Veterinary clearance evidence source (required)"
                placeholder="e.g. KePHIS Lab Cert #88"
                value={clearEvidence}
                onChange={(e) => setClearEvidence(e.target.value)}
              />
              <TextField
                label="Clearance reason (required)"
                placeholder="Explain veterinary clearance..."
                value={clearReason}
                onChange={(e) => setClearReason(e.target.value)}
              />
              <label className="flex items-center gap-xs text-body-sm text-ink">
                <input
                  type="checkbox"
                  checked={clearConfirmed}
                  onChange={(e) => setClearConfirmed(e.target.checked)}
                />
                I confirm authorized veterinary evidence supports clearing restriction #{r.id}.
              </label>
              <div className="flex justify-end gap-sm">
                <Button variant="secondary" onClick={() => setMode('view')}>
                  Cancel
                </Button>
                <Button
                  disabled={!clearConfirmed || clearMutation.isPending}
                  onClick={() => {
                    setErrMsg(null);
                    clearMutation.mutate({
                      clearanceReason: clearReason.trim(),
                      clearanceEvidenceSource: clearEvidence.trim(),
                    });
                  }}
                >
                  {clearMutation.isPending ? 'Clearing...' : 'Confirm clearance'}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
