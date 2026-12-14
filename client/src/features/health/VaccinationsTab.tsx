import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  VACCINATION_SCHEDULE_STATUSES,
  VACCINE_ADMIN_METHODS,
  VACCINE_TARGET_TYPES,
  createVaccinationScheduleSchema,
  createVaccineSchema,
  recordVaccinationSchema,
  updateVaccinationScheduleStatusSchema,
  type FlockItem,
  type VaccinationRecordItem,
  type VaccinationScheduleItem,
  type VaccinationScheduleStatus,
  type VaccineAdminMethod,
  type VaccineItem,
  type VaccineTargetType,
} from '@ziwani/shared';
import { Bell, Plus } from 'lucide-react';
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
  VACCINATION_STATUS_LABEL,
  VACCINATION_STATUS_TONE,
  VACCINE_METHOD_LABEL,
  VACCINE_TARGET_LABEL,
} from './healthLabels';

type SubView = 'schedules' | 'catalogue' | 'history';

export function VaccinationsTab({ canManage, flocks }: { canManage: boolean; flocks: FlockItem[] }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [subView, setSubView] = useState<SubView>('schedules');
  const [statusFilter, setStatusFilter] = useState<VaccinationScheduleStatus | 'OVERDUE' | ''>('');
  const [vaccineSearch, setVaccineSearch] = useState('');

  const [vaccineModal, setVaccineModal] = useState<{ open: boolean; editing: VaccineItem | null }>({
    open: false,
    editing: null,
  });
  const [scheduleModal, setScheduleModal] = useState<{ open: boolean; editing: VaccinationScheduleItem | null }>({
    open: false,
    editing: null,
  });
  const [statusModal, setStatusModal] = useState<VaccinationScheduleItem | null>(null);
  const [recordModal, setRecordModal] = useState<{
    open: boolean;
    schedule: VaccinationScheduleItem | null;
  }>({ open: false, schedule: null });

  const summaryQuery = useQuery({
    queryKey: ['vaccination-summary'],
    queryFn: poultryHealthService.vaccinationSummary,
  });

  const vaccinesQuery = useQuery({
    queryKey: ['vaccines', vaccineSearch],
    queryFn: () => poultryHealthService.listVaccines({ search: vaccineSearch || undefined }),
  });

  const schedulesQuery = useQuery({
    queryKey: ['vaccination-schedules', statusFilter],
    queryFn: () =>
      poultryHealthService.listVaccinationSchedules({
        status: statusFilter && statusFilter !== 'OVERDUE' ? statusFilter : undefined,
        overdueOnly: statusFilter === 'OVERDUE' ? true : undefined,
        pageSize: 50,
      }),
  });

  const recordsQuery = useQuery({
    queryKey: ['vaccination-records'],
    queryFn: () => poultryHealthService.listVaccinationRecords({ pageSize: 50 }),
    enabled: subView === 'history',
  });

  const syncReminders = useMutation({
    mutationFn: poultryHealthService.syncVaccinationReminders,
    onSuccess: (r) => {
      toast.show(`Synced reminders (${r.createdCount} new notifications)`);
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not sync reminders.', 'error'),
  });

  const toggleVaccineActive = useMutation({
    mutationFn: (v: VaccineItem) => poultryHealthService.updateVaccine(v.id, { isActive: !v.isActive }),
    onSuccess: (v) => {
      toast.show(v.isActive ? `Activated ${v.code}` : `Deactivated ${v.code}`);
      void queryClient.invalidateQueries({ queryKey: ['vaccines'] });
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not update vaccine.', 'error'),
  });

  const vaccines = vaccinesQuery.data ?? [];
  const activeVaccines = vaccines.filter((v) => v.isActive);
  const schedules = schedulesQuery.data?.items ?? [];
  const sum = summaryQuery.data;

  const scheduleColumns: Column<VaccinationScheduleItem>[] = [
    {
      key: 'date',
      header: 'Planned date',
      primary: true,
      render: (s) => (
        <div>
          <span className="tabular-nums">{formatDate(s.effectiveDate)}</span>
          {s.isOverdue && <span className="ml-xs text-label-sm font-semibold text-brick-text">(Overdue)</span>}
        </div>
      ),
    },
    { key: 'flock', header: 'Flock', render: (s) => `${s.flockReference ?? s.flockId}` },
    { key: 'vaccine', header: 'Vaccine', render: (s) => `${s.vaccineCode ?? ''} ${s.vaccineName ?? ''}` },
    { key: 'name', header: 'Schedule / Stage', render: (s) => s.scheduleName ?? s.recommendedStage ?? '-' },
    { key: 'source', header: 'Vet guidance', render: (s) => s.veterinaryGuidanceSource },
    {
      key: 'status',
      header: 'Status',
      render: (s) => (
        <StatusDot
          tone={s.isOverdue ? 'brick' : VACCINATION_STATUS_TONE[s.status]}
          label={s.isOverdue ? 'Overdue' : VACCINATION_STATUS_LABEL[s.status]}
        />
      ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (s: VaccinationScheduleItem) =>
              s.status === 'SCHEDULED' || s.status === 'POSTPONED' ? (
                <div className="flex flex-wrap justify-end gap-xs">
                  <Button onClick={() => setRecordModal({ open: true, schedule: s })}>Administer</Button>
                  <Button variant="secondary" onClick={() => setScheduleModal({ open: true, editing: s })}>
                    Edit
                  </Button>
                  <Button variant="secondary" onClick={() => setStatusModal(s)}>
                    Status
                  </Button>
                </div>
              ) : (
                <span className="text-label-sm text-ink-muted">{s.statusReason ?? '-'}</span>
              ),
          },
        ]
      : []),
  ];

  const vaccineColumns: Column<VaccineItem>[] = [
    { key: 'code', header: 'Code', primary: true, render: (v) => v.code },
    { key: 'name', header: 'Vaccine', render: (v) => v.name },
    { key: 'disease', header: 'Disease targeted', render: (v) => v.diseasePrevented },
    { key: 'target', header: 'Target', render: (v) => VACCINE_TARGET_LABEL[v.targetPoultryType] },
    { key: 'method', header: 'Route', render: (v) => VACCINE_METHOD_LABEL[v.administrationMethod] },
    {
      key: 'status',
      header: 'Status',
      render: (v) => <StatusDot tone={v.isActive ? 'green' : 'grey'} label={v.isActive ? 'Active' : 'Inactive'} />,
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            align: 'right' as const,
            render: (v: VaccineItem) => (
              <div className="flex justify-end gap-xs">
                <Button variant="secondary" onClick={() => setVaccineModal({ open: true, editing: v })}>
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  disabled={toggleVaccineActive.isPending}
                  onClick={() => toggleVaccineActive.mutate(v)}
                >
                  {v.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const historyColumns: Column<VaccinationRecordItem>[] = [
    { key: 'date', header: 'Date', primary: true, render: (r) => formatDate(r.administeredDate) },
    { key: 'flock', header: 'Flock', render: (r) => `${r.flockReference ?? r.flockId} (${r.houseCode ?? ''})` },
    { key: 'vaccine', header: 'Vaccine', render: (r) => `${r.vaccineCode ?? ''} ${r.vaccineName ?? ''}` },
    { key: 'batch', header: 'Batch / Expiry', render: (r) => `${r.batchNumber} · exp ${formatDate(r.expiryDate)}` },
    {
      key: 'counts',
      header: 'Covered / Missed',
      align: 'right',
      render: (r) => `${formatNumber(r.birdsCovered)} / ${formatNumber(r.birdsMissed)}`,
    },
    { key: 'method', header: 'Route', render: (r) => VACCINE_METHOD_LABEL[r.administrationMethod] },
    { key: 'by', header: 'Recorded by', render: (r) => r.administeredByName ?? '-' },
  ];

  return (
    <div className="space-y-lg">
      {sum && (
        <div className="grid grid-cols-2 gap-md lg:grid-cols-4">
          {[
            { label: 'Upcoming schedules', value: formatNumber(sum.upcomingCount) },
            { label: 'Overdue schedules', value: formatNumber(sum.overdueCount) },
            { label: 'Postponed schedules', value: formatNumber(sum.postponedCount) },
            { label: 'Administered (14d)', value: formatNumber(sum.completedRecentCount) },
          ].map((k) => (
            <Panel key={k.label}>
              <p className="text-label-sm text-ink-subtle">{k.label}</p>
              <p className="mt-xs text-numeric-stat tabular-nums text-ink">{k.value}</p>
            </Panel>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div className="flex flex-wrap gap-sm">
          {([
            ['schedules', 'Schedules'],
            ['catalogue', 'Vaccine catalogue'],
            ['history', 'Vaccination history'],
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

        {canManage && (
          <div className="flex flex-wrap gap-sm">
            <Button variant="secondary" disabled={syncReminders.isPending} onClick={() => syncReminders.mutate()}>
              <Bell className="mr-xs h-4 w-4" aria-hidden="true" />
              Sync reminders
            </Button>
            <Button variant="secondary" onClick={() => setVaccineModal({ open: true, editing: null })}>
              <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
              Add vaccine
            </Button>
            <Button variant="secondary" onClick={() => setScheduleModal({ open: true, editing: null })}>
              <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
              Schedule vaccination
            </Button>
            <Button onClick={() => setRecordModal({ open: true, schedule: null })}>
              <Plus className="mr-xs h-4 w-4" aria-hidden="true" />
              Record administration
            </Button>
          </div>
        )}
      </div>

      {subView === 'schedules' && (
        <Panel title="Vaccination schedules">
          <div className="mb-md max-w-xs">
            <SelectField
              label="Filter schedules"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as VaccinationScheduleStatus | 'OVERDUE' | '')}
              options={[
                { value: '', label: 'All schedules' },
                { value: 'OVERDUE', label: 'Overdue only' },
                ...VACCINATION_SCHEDULE_STATUSES.map((st) => ({
                  value: st,
                  label: VACCINATION_STATUS_LABEL[st],
                })),
              ]}
            />
          </div>
          {schedulesQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted">Loading schedules...</p>
          ) : schedules.length === 0 ? (
            <EmptyState
              title="No vaccination schedules"
              description="Schedules are entered from farm-approved veterinary protocols."
            />
          ) : (
            <DataTable caption="Vaccination schedules" columns={scheduleColumns} rows={schedules} rowKey={(s) => s.id} />
          )}
        </Panel>
      )}

      {subView === 'catalogue' && (
        <Panel title="Vaccine catalogue">
          <div className="mb-md max-w-sm">
            <TextField
              label="Search vaccines"
              placeholder="Code, name, or disease"
              value={vaccineSearch}
              onChange={(e) => setVaccineSearch(e.target.value)}
            />
          </div>
          {vaccinesQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted">Loading vaccines...</p>
          ) : vaccines.length === 0 ? (
            <EmptyState title="No vaccines in catalogue" description="Register approved vaccines for flock schedules." />
          ) : (
            <DataTable caption="Vaccine catalogue" columns={vaccineColumns} rows={vaccines} rowKey={(v) => v.id} />
          )}
        </Panel>
      )}

      {subView === 'history' && (
        <Panel title="Vaccination administration history">
          {recordsQuery.isLoading ? (
            <p className="py-md text-body-md text-ink-muted">Loading vaccination history...</p>
          ) : (recordsQuery.data?.items.length ?? 0) === 0 ? (
            <EmptyState title="No vaccinations recorded yet" description="Actual administration records appear here." />
          ) : (
            <DataTable
              caption="Vaccination administration history"
              columns={historyColumns}
              rows={recordsQuery.data?.items ?? []}
              rowKey={(r) => r.id}
            />
          )}
        </Panel>
      )}

      {canManage && (
        <>
          <VaccineModal
            open={vaccineModal.open}
            editing={vaccineModal.editing}
            onClose={() => setVaccineModal({ open: false, editing: null })}
          />
          <ScheduleModal
            open={scheduleModal.open}
            editing={scheduleModal.editing}
            flocks={flocks}
            vaccines={activeVaccines}
            onClose={() => setScheduleModal({ open: false, editing: null })}
          />
          <ScheduleStatusModal schedule={statusModal} onClose={() => setStatusModal(null)} />
          <RecordVaccinationModal
            open={recordModal.open}
            schedule={recordModal.schedule}
            flocks={flocks}
            vaccines={activeVaccines}
            onClose={() => setRecordModal({ open: false, schedule: null })}
          />
        </>
      )}
    </div>
  );
}

function VaccineModal({
  open,
  editing,
  onClose,
}: {
  open: boolean;
  editing: VaccineItem | null;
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
    resolver: zodResolver(createVaccineSchema),
    defaultValues: {
      code: '',
      name: '',
      targetPoultryType: 'ALL' as VaccineTargetType,
      diseasePrevented: '',
      administrationMethod: 'DRINKING_WATER' as VaccineAdminMethod,
    },
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      reset({
        code: editing?.code ?? '',
        name: editing?.name ?? '',
        description: editing?.description ?? '',
        targetPoultryType: editing?.targetPoultryType ?? 'ALL',
        diseasePrevented: editing?.diseasePrevented ?? '',
        administrationMethod: editing?.administrationMethod ?? 'DRINKING_WATER',
        manufacturer: editing?.manufacturer ?? '',
        formulation: editing?.formulation ?? '',
        storageInstructions: editing?.storageInstructions ?? '',
        referenceDoc: editing?.referenceDoc ?? '',
      });
    }
  }, [open, editing, reset]);

  const mutation = useMutation({
    mutationFn: (data: ReturnType<typeof createVaccineSchema.parse>) =>
      editing
        ? poultryHealthService.updateVaccine(editing.id, {
            name: data.name,
            description: data.description,
            targetPoultryType: data.targetPoultryType,
            diseasePrevented: data.diseasePrevented,
            administrationMethod: data.administrationMethod,
            manufacturer: data.manufacturer,
            formulation: data.formulation,
            storageInstructions: data.storageInstructions,
            referenceDoc: data.referenceDoc,
          })
        : poultryHealthService.createVaccine(data),
    onSuccess: (v) => {
      toast.show(editing ? `Updated ${v.code}` : `Registered ${v.code}`);
      void queryClient.invalidateQueries({ queryKey: ['vaccines'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not save vaccine.'),
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? `Edit vaccine ${editing.code}` : 'Add vaccine'}>
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Code" disabled={Boolean(editing)} error={errors.code?.message} {...register('code')} />
          <TextField label="Vaccine name" error={errors.name?.message} {...register('name')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Disease targeted" error={errors.diseasePrevented?.message} {...register('diseasePrevented')} />
          <TextField label="Manufacturer" error={errors.manufacturer?.message} {...register('manufacturer')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Target poultry type"
            options={VACCINE_TARGET_TYPES.map((t) => ({ value: t, label: VACCINE_TARGET_LABEL[t] }))}
            {...register('targetPoultryType')}
          />
          <SelectField
            label="Administration route"
            options={VACCINE_ADMIN_METHODS.map((m) => ({ value: m, label: VACCINE_METHOD_LABEL[m] }))}
            {...register('administrationMethod')}
          />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Formulation" placeholder="e.g. Live freeze-dried" {...register('formulation')} />
          <TextField label="Storage instructions" placeholder="e.g. 2°C to 8°C" {...register('storageInstructions')} />
        </div>
        <TextField label="Reference documentation" placeholder="Manufacturer leaflet or vet protocol ref" {...register('referenceDoc')} />
        <TextField label="Description" {...register('description')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save vaccine'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleModal({
  open,
  editing,
  flocks,
  vaccines,
  onClose,
}: {
  open: boolean;
  editing: VaccinationScheduleItem | null;
  flocks: FlockItem[];
  vaccines: VaccineItem[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createVaccinationScheduleSchema),
    defaultValues: {
      flockId: flocks[0]?.id,
      vaccineId: vaccines[0]?.id,
      scheduledDate: today,
      veterinaryGuidanceSource: '',
    },
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      reset({
        scheduleName: editing?.scheduleName ?? '',
        flockId: editing?.flockId ?? flocks[0]?.id,
        vaccineId: editing?.vaccineId ?? vaccines[0]?.id,
        scheduledDate: editing?.scheduledDate ?? today,
        recommendedAgeDays: editing?.recommendedAgeDays ?? undefined,
        recommendedStage: editing?.recommendedStage ?? '',
        veterinaryGuidanceSource: editing?.veterinaryGuidanceSource ?? '',
        vetInstructions: editing?.vetInstructions ?? '',
        notes: editing?.notes ?? '',
      });
    }
  }, [open, editing, flocks, vaccines, reset, today]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof createVaccinationScheduleSchema.parse>) =>
      editing
        ? poultryHealthService.updateVaccinationSchedule(editing.id, {
            scheduleName: d.scheduleName,
            scheduledDate: d.scheduledDate,
            recommendedAgeDays: d.recommendedAgeDays ?? null,
            recommendedStage: d.recommendedStage,
            veterinaryGuidanceSource: d.veterinaryGuidanceSource,
            vetInstructions: d.vetInstructions,
            notes: d.notes,
          })
        : poultryHealthService.createVaccinationSchedule(d),
    onSuccess: () => {
      toast.show(editing ? 'Schedule updated' : 'Vaccination scheduled');
      void queryClient.invalidateQueries({ queryKey: ['vaccination-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['vaccination-summary'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not save schedule.'),
  });

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit vaccination schedule' : 'Schedule vaccination'}>
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <TextField label="Schedule name" placeholder="e.g. Week 3 Newcastle Booster" {...register('scheduleName')} />
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Active flock"
            disabled={Boolean(editing)}
            error={errors.flockId?.message}
            options={[
              { value: '', label: 'Select flock' },
              ...flocks.map((f) => ({ value: String(f.id), label: `${f.reference} — ${f.name}` })),
            ]}
            {...register('flockId')}
          />
          <SelectField
            label="Vaccine"
            disabled={Boolean(editing)}
            error={errors.vaccineId?.message}
            options={[
              { value: '', label: 'Select vaccine' },
              ...vaccines.map((v) => ({ value: String(v.id), label: `${v.code} — ${v.name}` })),
            ]}
            {...register('vaccineId')}
          />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <TextField label="Planned date" type="date" error={errors.scheduledDate?.message} {...register('scheduledDate')} />
          <TextField
            label="Target age (days)"
            type="number"
            min={0}
            {...register('recommendedAgeDays', {
              setValueAs: (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
            })}
          />
          <TextField label="Stage" placeholder="e.g. Grower" {...register('recommendedStage')} />
        </div>
        <TextField
          label="Veterinary guidance source"
          placeholder="e.g. Dr. Mwangi Protocol #12"
          error={errors.veterinaryGuidanceSource?.message}
          {...register('veterinaryGuidanceSource')}
        />
        <TextField label="Veterinary instructions" placeholder="Approved route & handling instructions" {...register('vetInstructions')} />
        <TextField label="Notes" {...register('notes')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save schedule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleStatusModal({
  schedule,
  onClose,
}: {
  schedule: VaccinationScheduleItem | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(updateVaccinationScheduleStatusSchema),
    defaultValues: {
      status: 'POSTPONED' as const,
      postponedToDate: '',
      statusReason: '',
    },
  });

  const selectedStatus = watch('status');

  useEffect(() => {
    if (schedule) {
      setErr(null);
      reset({ status: 'POSTPONED', postponedToDate: undefined, statusReason: '' });
    }
  }, [schedule, reset]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof updateVaccinationScheduleStatusSchema.parse>) =>
      poultryHealthService.updateVaccinationScheduleStatus(schedule!.id, d),
    onSuccess: (s) => {
      toast.show(`Schedule marked ${VACCINATION_STATUS_LABEL[s.status]}`);
      void queryClient.invalidateQueries({ queryKey: ['vaccination-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['vaccination-summary'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not update schedule status.'),
  });

  return (
    <Modal open={schedule !== null} onClose={onClose} title="Update schedule status">
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <SelectField
          label="New status (use Administer to complete)"
          error={errors.status?.message}
          options={[
            { value: 'POSTPONED', label: 'Postponed' },
            { value: 'MISSED', label: 'Missed' },
            { value: 'CANCELLED', label: 'Cancelled' },
            { value: 'SCHEDULED', label: 'Scheduled' },
          ]}
          {...register('status')}
        />
        {selectedStatus === 'POSTPONED' && (
          <TextField
            label="Postponed to date"
            type="date"
            error={errors.postponedToDate?.message}
            {...register('postponedToDate', { setValueAs: (v) => (v === '' ? undefined : v) })}
          />
        )}
        <TextField label="Reason" placeholder="Required reason for status change" error={errors.statusReason?.message} {...register('statusReason')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Confirm status'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RecordVaccinationModal({
  open,
  schedule,
  flocks,
  vaccines,
  onClose,
}: {
  open: boolean;
  schedule: VaccinationScheduleItem | null;
  flocks: FlockItem[];
  vaccines: VaccineItem[];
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
    formState: { errors },
  } = useForm({
    resolver: zodResolver(recordVaccinationSchema),
    defaultValues: {
      administeredDate: today,
      birdsMissed: 0,
      administrationMethod: 'DRINKING_WATER' as VaccineAdminMethod,
    },
  });

  useEffect(() => {
    if (open) {
      setErr(null);
      setIdemKey(crypto.randomUUID());
      reset({
        scheduleId: schedule?.id,
        flockId: schedule?.flockId ?? flocks[0]?.id,
        vaccineId: schedule?.vaccineId ?? vaccines[0]?.id,
        administeredDate: today,
        birdsCovered: undefined,
        birdsMissed: 0,
        administrationMethod: 'DRINKING_WATER',
        batchNumber: '',
        expiryDate: '',
        veterinaryProfessional: '',
        dosageInstructions: schedule?.vetInstructions ?? '',
        notes: '',
      });
    }
  }, [open, schedule, flocks, vaccines, reset, today]);

  const mutation = useMutation({
    mutationFn: (d: ReturnType<typeof recordVaccinationSchema.parse>) =>
      poultryHealthService.recordVaccination({ ...d, idempotencyKey: idemKey }),
    onSuccess: () => {
      toast.show('Vaccination administration recorded');
      void queryClient.invalidateQueries({ queryKey: ['vaccination-schedules'] });
      void queryClient.invalidateQueries({ queryKey: ['vaccination-records'] });
      void queryClient.invalidateQueries({ queryKey: ['vaccination-summary'] });
      onClose();
    },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not record vaccination.'),
  });

  return (
    <Modal open={open} onClose={onClose} title="Record vaccination administration">
      <form className="space-y-md" onSubmit={handleSubmit((d) => mutation.mutate(d))} noValidate>
        {err && (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {err}
          </p>
        )}
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <SelectField
            label="Active flock"
            disabled={Boolean(schedule)}
            error={errors.flockId?.message}
            options={[
              { value: '', label: 'Select flock' },
              ...flocks.map((f) => ({
                value: String(f.id),
                label: `${f.reference} — ${f.name} (${f.currentPopulation} birds)`,
              })),
            ]}
            {...register('flockId')}
          />
          <SelectField
            label="Vaccine"
            disabled={Boolean(schedule)}
            error={errors.vaccineId?.message}
            options={[
              { value: '', label: 'Select vaccine' },
              ...vaccines.map((v) => ({ value: String(v.id), label: `${v.code} — ${v.name}` })),
            ]}
            {...register('vaccineId')}
          />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <TextField label="Administered date" type="date" error={errors.administeredDate?.message} {...register('administeredDate')} />
          <TextField label="Birds vaccinated" type="number" min={1} error={errors.birdsCovered?.message} {...register('birdsCovered')} />
          <TextField label="Birds missed" type="number" min={0} error={errors.birdsMissed?.message} {...register('birdsMissed')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-3">
          <SelectField
            label="Administration route"
            options={VACCINE_ADMIN_METHODS.map((m) => ({ value: m, label: VACCINE_METHOD_LABEL[m] }))}
            {...register('administrationMethod')}
          />
          <TextField label="Batch / lot number" error={errors.batchNumber?.message} {...register('batchNumber')} />
          <TextField label="Batch expiry date" type="date" error={errors.expiryDate?.message} {...register('expiryDate')} />
        </div>
        <div className="grid grid-cols-1 gap-md sm:grid-cols-2">
          <TextField label="Veterinary professional" placeholder="Optional" {...register('veterinaryProfessional')} />
          <TextField label="Vet-approved dosage instructions" placeholder="As instructed by vet" {...register('dosageInstructions')} />
        </div>
        <TextField label="Notes" {...register('notes')} />
        <div className="flex justify-end gap-sm pt-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save administration'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
