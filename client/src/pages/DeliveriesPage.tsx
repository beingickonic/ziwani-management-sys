import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  assignDeliverySchema,
  DELIVERY_FAILURE_REASONS,
  handToCarrierSchema,
  type DeliveryFailureReason,
  type DeliveryListQuery,
  type DispatchDeliveryItem,
} from '@ziwani/shared';
import { useEffect, useState, type FormEvent } from 'react';
import {
  Button,
  EmptyState,
  Modal,
  PageHeader,
  Panel,
  SelectField,
  StatusDot,
  TextField,
  useToast,
} from '../components';
import { useAuth } from '../features/auth/AuthContext';
import { ApiError } from '../lib/api';
import { deliveriesService } from '../services/deliveries';

type TabKey = NonNullable<DeliveryListQuery['tab']>;

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'READY', label: 'Ready to dispatch' },
  { key: 'ON_THE_WAY', label: 'On the way' },
  { key: 'DONE', label: 'Done' },
  { key: 'PROBLEMS', label: 'Problems' },
];

const EMPTY_STATE: Record<TabKey, { title: string; description: string }> = {
  READY: {
    title: 'No orders ready to dispatch',
    description: 'Confirmed delivery orders will appear here once they are ready for a rider or parcel carrier.',
  },
  ON_THE_WAY: {
    title: 'No deliveries on the way',
    description: 'Boda riders on route and parcels handed to carriers will appear here.',
  },
  DONE: {
    title: 'No completed deliveries yet',
    description: 'Delivered and collected orders will appear here.',
  },
  PROBLEMS: {
    title: 'No delivery problems right now',
    description: 'Failed delivery attempts and parcels waiting more than 3 days for collection will appear here.',
  },
};

const FAILURE_LABELS: Record<DeliveryFailureReason, string> = {
  CUSTOMER_UNREACHABLE: 'Customer unreachable',
  WRONG_ADDRESS: 'Wrong address',
  REFUSED: 'Refused',
  OTHER: 'Other',
};

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Waiting for rider',
  ASSIGNED: 'Rider assigned',
  ON_ROUTE: 'On the way',
  DELIVERED: 'Delivered',
  HANDED_TO_CARRIER: 'Handed to carrier',
  COLLECTED: 'Collected',
  PROBLEM: 'Problem',
  CANCELLED: 'Cancelled',
};

function getStaleAgeLabel(dispatchedAt: string | null): string | null {
  if (!dispatchedAt) return null;
  const ageMs = Date.now() - new Date(dispatchedAt).getTime();
  const days = Math.floor(ageMs / (24 * 60 * 60 * 1000));
  if (days < 3) return null;
  return `${days} days since handover`;
}

export function DeliveriesPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const canOverridePayment = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  const [tab, setTab] = useState<TabKey>('READY');
  const [assignTarget, setAssignTarget] = useState<DispatchDeliveryItem | null>(null);
  const [startTarget, setStartTarget] = useState<DispatchDeliveryItem | null>(null);
  const [carrierTarget, setCarrierTarget] = useState<DispatchDeliveryItem | null>(null);
  const [failTarget, setFailTarget] = useState<DispatchDeliveryItem | null>(null);

  const listQuery = useQuery({
    queryKey: ['deliveries', tab],
    queryFn: () => deliveriesService.list({ tab, page: 1, pageSize: 50 }),
  });

  const driversQuery = useQuery({
    queryKey: ['deliveries-drivers'],
    queryFn: deliveriesService.listDrivers,
  });

  async function refreshAll() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['deliveries'] }),
      qc.invalidateQueries({ queryKey: ['internal-orders'] }),
    ]);
  }

  const deliverMutation = useMutation({
    mutationFn: (id: number) => deliveriesService.deliver(id, {}),
    onSuccess: async (d) => {
      await refreshAll();
      toast.show(`Order ${d.orderNumber} marked delivered`);
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not mark delivered.'),
  });

  const collectMutation = useMutation({
    mutationFn: (id: number) => deliveriesService.collect(id, {}),
    onSuccess: async (d) => {
      await refreshAll();
      toast.show(`Order ${d.orderNumber} marked collected`);
    },
    onError: (err) => toast.show(err instanceof ApiError ? err.message : 'Could not mark collected.'),
  });

  const items = listQuery.data?.items ?? [];
  const drivers = driversQuery.data ?? [];

  function renderActions(d: DispatchDeliveryItem) {
    const isPaid = d.paymentStatus === 'PAID';
    const actions: React.ReactNode[] = [];

    if (d.deliveryMode === 'BODA') {
      if (['PENDING', 'ASSIGNED', 'PROBLEM'].includes(d.status)) {
        actions.push(
          <Button key="assign" variant="secondary" onClick={() => setAssignTarget(d)}>
            {d.driverId || d.riderName ? 'Reassign rider' : 'Assign rider'}
          </Button>,
        );
      }
      if (d.status === 'ASSIGNED') {
        actions.push(
          <Button key="start" onClick={() => setStartTarget(d)}>
            Start delivery
          </Button>,
        );
      }
      if (d.status === 'ON_ROUTE') {
        actions.push(
          <Button
            key="deliver"
            disabled={deliverMutation.isPending}
            onClick={() => deliverMutation.mutate(d.id)}
          >
            Mark delivered
          </Button>,
        );
      }
    } else {
      if (['PENDING', 'ASSIGNED', 'PROBLEM'].includes(d.status)) {
        actions.push(
          <Button key="assign" variant="secondary" onClick={() => setAssignTarget(d)}>
            {d.driverId ? 'Reassign driver' : 'Assign driver'}
          </Button>,
        );
        actions.push(
          <Button key="hand" onClick={() => setCarrierTarget(d)}>
            Hand to carrier
          </Button>,
        );
      }
      if (d.status === 'HANDED_TO_CARRIER') {
        actions.push(
          <Button
            key="collect"
            disabled={collectMutation.isPending}
            onClick={() => collectMutation.mutate(d.id)}
          >
            Mark collected
          </Button>,
        );
      }
    }

    if (['ASSIGNED', 'ON_ROUTE', 'HANDED_TO_CARRIER'].includes(d.status)) {
      actions.push(
        <Button key="fail" variant="secondary" onClick={() => setFailTarget(d)}>
          Could not deliver
        </Button>,
      );
    }

    return (
      <div className="flex flex-col items-stretch gap-xs sm:items-end">
        {!isPaid && ['PENDING', 'ASSIGNED', 'PROBLEM'].includes(d.status) ? (
          <p className="text-label-sm font-medium text-amber-text">
            Payment required before dispatch
          </p>
        ) : null}
        <div className="flex flex-wrap gap-xs">{actions}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-lg">
      <PageHeader description="Assign riders, hand parcels to carriers, and follow up on delivery problems." />

      <div className="flex flex-wrap gap-xs border-b border-border pb-sm" role="tablist" aria-label="Delivery queues">
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`inline-flex min-h-[44px] items-center rounded-control border px-4 py-2 text-label-md font-semibold transition-colors ${
                active
                  ? 'border-pine bg-pine text-white'
                  : 'border-border bg-white text-ink hover:bg-surface-subtle'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {listQuery.isLoading ? (
        <Panel className="p-xl">
          <p className="text-center text-body-md text-ink-muted" role="status">
            Loading deliveries...
          </p>
        </Panel>
      ) : listQuery.isError ? (
        <Panel className="p-xl">
          <EmptyState
            title="Could not load deliveries"
            description="Check your connection and try again."
            action={
              <Button variant="secondary" onClick={() => void listQuery.refetch()}>
                Retry
              </Button>
            }
          />
        </Panel>
      ) : items.length === 0 ? (
        <Panel className="p-xl">
          <EmptyState title={EMPTY_STATE[tab].title} description={EMPTY_STATE[tab].description} />
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-border bg-surface-subtle text-label-sm text-ink-muted">
                  <th className="px-md py-sm font-semibold">Order</th>
                  <th className="px-md py-sm font-semibold">Customer & zone</th>
                  <th className="px-md py-sm font-semibold">Mode & rider/carrier</th>
                  <th className="px-md py-sm font-semibold">Payment</th>
                  <th className="px-md py-sm font-semibold">Status</th>
                  <th className="px-md py-sm text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((d) => {
                  const staleAge = d.deliveryMode === 'PARCEL' ? getStaleAgeLabel(d.dispatchedAt) : null;
                  const riderDisplay = d.driverName
                    ? `${d.driverName}${d.riderPhone ? ` (${d.riderPhone})` : ''}`
                    : d.riderName
                      ? `${d.riderName} (Outside${d.riderPhone ? `, ${d.riderPhone}` : ''})`
                      : null;
                  return (
                    <tr key={d.id} className="align-top hover:bg-surface-subtle/50">
                      <td className="px-md py-md">
                        <p className="font-semibold text-ink">{d.orderNumber}</p>
                        <p className="text-label-sm text-ink-muted">
                          {d.items.map((i) => `${i.quantityUnits}× ${i.name}`).join(', ')}
                        </p>
                      </td>
                      <td className="px-md py-md">
                        <p className="font-medium text-ink">{d.customerName}</p>
                        {d.customerPhone ? (
                          <p className="text-label-sm">
                            <a href={`tel:${d.customerPhone.replace(/\s+/g, '')}`} className="text-pine underline">
                              {d.customerPhone}
                            </a>
                          </p>
                        ) : null}
                        <p className="text-label-sm text-ink-muted">
                          {d.zoneName ?? '—'}
                          {d.deliveryAddress ? ` — ${d.deliveryAddress}` : ''}
                        </p>
                      </td>
                      <td className="px-md py-md">
                        <p className="font-medium text-ink">
                          {d.deliveryMode === 'PARCEL' ? 'Parcel to stage' : 'Boda to door'}
                        </p>
                        {d.deliveryMode === 'BODA' ? (
                          <p className="text-label-sm text-ink-muted">{riderDisplay ?? 'Unassigned'}</p>
                        ) : d.carrierName ? (
                          <p className="text-label-sm text-ink-muted">
                            {d.carrierName} · Ref {d.parcelReference} · {d.stageName} stage
                          </p>
                        ) : (
                          <p className="text-label-sm text-ink-muted">Not handed to carrier</p>
                        )}
                      </td>
                      <td className="px-md py-md">
                        <StatusDot
                          tone={d.paymentStatus === 'PAID' ? 'green' : 'amber'}
                          label={d.paymentStatus === 'PAID' ? 'Paid' : 'Not paid'}
                        />
                        {d.paymentReversedAfterDispatch ? (
                          <p className="mt-xs text-label-sm font-medium text-brick-text">
                            Payment reversed after dispatch
                          </p>
                        ) : null}
                      </td>
                      <td className="px-md py-md">
                        <StatusDot
                          tone={
                            d.status === 'PROBLEM' || staleAge
                              ? 'brick'
                              : d.status === 'DELIVERED' || d.status === 'COLLECTED'
                                ? 'green'
                                : 'amber'
                          }
                          label={STATUS_LABEL[d.status] ?? d.status}
                        />
                        {d.failureReason ? (
                          <p className="mt-xs text-label-sm text-brick-text">{d.failureReason}</p>
                        ) : null}
                        {staleAge ? <p className="mt-xs text-label-sm text-brick-text">{staleAge}</p> : null}
                      </td>
                      <td className="px-md py-md text-right">{renderActions(d)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-border md:hidden">
            {items.map((d) => {
              const staleAge = d.deliveryMode === 'PARCEL' ? getStaleAgeLabel(d.dispatchedAt) : null;
              return (
                <li key={d.id} className="flex flex-col gap-sm p-md">
                  <div className="flex items-start justify-between gap-sm">
                    <div>
                      <p className="font-semibold text-ink">{d.orderNumber}</p>
                      <p className="text-label-sm text-ink-muted">
                        {d.deliveryMode === 'PARCEL' ? 'Parcel to stage' : 'Boda to door'} · {d.zoneName ?? '—'}
                      </p>
                    </div>
                    <StatusDot
                      tone={d.paymentStatus === 'PAID' ? 'green' : 'amber'}
                      label={d.paymentStatus === 'PAID' ? 'Paid' : 'Not paid'}
                    />
                  </div>
                  {d.paymentReversedAfterDispatch ? (
                    <p className="text-label-sm font-medium text-brick-text">
                      Payment reversed after dispatch
                    </p>
                  ) : null}
                  <div className="text-body-sm">
                    <p className="font-medium text-ink">{d.customerName}</p>
                    {d.customerPhone ? (
                      <a href={`tel:${d.customerPhone.replace(/\s+/g, '')}`} className="text-pine underline">
                        {d.customerPhone}
                      </a>
                    ) : null}
                    {d.deliveryAddress ? <p className="text-ink-muted">{d.deliveryAddress}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-sm">
                    <StatusDot
                      tone={
                        d.status === 'PROBLEM' || staleAge
                          ? 'brick'
                          : d.status === 'DELIVERED' || d.status === 'COLLECTED'
                            ? 'green'
                            : 'amber'
                      }
                      label={STATUS_LABEL[d.status] ?? d.status}
                    />
                    {d.failureReason ? <span className="text-label-sm text-brick-text">{d.failureReason}</span> : null}
                    {staleAge ? <span className="text-label-sm text-brick-text">{staleAge}</span> : null}
                  </div>
                  {renderActions(d)}
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      <AssignRiderModal
        delivery={assignTarget}
        drivers={drivers}
        onClose={() => setAssignTarget(null)}
        onSaved={async () => {
          await refreshAll();
          setAssignTarget(null);
        }}
      />

      <StartDeliveryModal
        delivery={startTarget}
        canOverridePayment={canOverridePayment}
        onClose={() => setStartTarget(null)}
        onSaved={async () => {
          await refreshAll();
          setStartTarget(null);
        }}
      />

      <HandToCarrierModal
        delivery={carrierTarget}
        canOverridePayment={canOverridePayment}
        onClose={() => setCarrierTarget(null)}
        onSaved={async () => {
          await refreshAll();
          setCarrierTarget(null);
        }}
      />

      <FailDeliveryModal
        delivery={failTarget}
        onClose={() => setFailTarget(null)}
        onSaved={async () => {
          await refreshAll();
          setFailTarget(null);
        }}
      />
    </div>
  );
}

function AssignRiderModal({
  delivery,
  drivers,
  onClose,
  onSaved,
}: {
  delivery: DispatchDeliveryItem | null;
  drivers: Array<{ id: number; fullName: string; phone: string | null }>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'DRIVER' | 'OUTSIDE'>('DRIVER');
  const [driverId, setDriverId] = useState('');
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isParcel = delivery?.deliveryMode === 'PARCEL';

  useEffect(() => {
    if (!delivery) return;
    setMode(!isParcel && delivery.riderName && !delivery.driverId ? 'OUTSIDE' : 'DRIVER');
    setDriverId(delivery.driverId ? String(delivery.driverId) : drivers[0] ? String(drivers[0].id) : '');
    setRiderName(delivery.riderName ?? '');
    setRiderPhone(delivery.riderPhone ?? '');
    setNote(delivery.dispatcherNote ?? '');
    setError(null);
  }, [delivery, drivers, isParcel]);

  const mutation = useMutation({
    mutationFn: () => {
      const effectiveMode = isParcel ? 'DRIVER' : mode;
      const payload =
        effectiveMode === 'DRIVER'
          ? { driverId: driverId ? Number(driverId) : undefined, dispatcherNote: note.trim() || null }
          : { riderName: riderName.trim(), riderPhone: riderPhone.trim(), dispatcherNote: note.trim() || null };
      const parsed = assignDeliverySchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? (isParcel ? 'Invalid driver details.' : 'Invalid rider details.'));
      }
      return deliveriesService.assign(delivery!.id, parsed.data);
    },
    onSuccess: async (d) => {
      toast.show(`${isParcel ? 'Driver' : 'Rider'} assigned to ${d.orderNumber}`);
      await onSaved();
    },
    onError: (err) => {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : isParcel
              ? 'Could not assign driver.'
              : 'Could not assign rider.',
      );
    },
  });

  return (
    <Modal
      open={Boolean(delivery)}
      onClose={onClose}
      title={`${isParcel ? 'Assign driver' : 'Assign rider'} · ${delivery?.orderNumber ?? ''}`}
    >
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-col gap-md"
      >
        {!isParcel ? (
          <div className="flex gap-sm">
            <Button
              type="button"
              variant={mode === 'DRIVER' ? 'primary' : 'secondary'}
              onClick={() => setMode('DRIVER')}
            >
              Farm driver
            </Button>
            <Button
              type="button"
              variant={mode === 'OUTSIDE' ? 'primary' : 'secondary'}
              onClick={() => setMode('OUTSIDE')}
            >
              Outside rider
            </Button>
          </div>
        ) : null}

        {isParcel || mode === 'DRIVER' ? (
          <SelectField
            label="Active driver"
            value={driverId}
            onChange={(e) => setDriverId(e.target.value)}
            options={[
              { value: '', label: 'Select a driver' },
              ...drivers.map((dr) => ({
                value: String(dr.id),
                label: `${dr.fullName}${dr.phone ? ` (${dr.phone})` : ''}`,
              })),
            ]}
          />
        ) : (
          <>
            <TextField
              label="Outside rider name"
              value={riderName}
              onChange={(e) => setRiderName(e.target.value)}
              placeholder="e.g. Joseph Mutua"
            />
            <TextField
              label="Outside rider phone"
              value={riderPhone}
              onChange={(e) => setRiderPhone(e.target.value)}
              placeholder="07XX XXX XXX"
            />
          </>
        )}

        <TextField
          label="Dispatcher note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />

        {error ? (
          <p role="alert" className="text-body-sm text-brick-text">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : isParcel ? 'Assign driver' : 'Assign rider'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function StartDeliveryModal({
  delivery,
  canOverridePayment,
  onClose,
  onSaved,
}: {
  delivery: DispatchDeliveryItem | null;
  canOverridePayment: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOverride(false);
    setReason('');
    setError(null);
  }, [delivery]);

  const mutation = useMutation({
    mutationFn: () =>
      deliveriesService.start(delivery!.id, {
        ...(override ? { paymentOverride: true, paymentOverrideReason: reason.trim() } : {}),
      }),
    onSuccess: async (d) => {
      toast.show(`Delivery started for ${d.orderNumber}`);
      await onSaved();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not start delivery.'),
  });

  const isUnpaid = delivery && delivery.paymentStatus !== 'PAID';

  return (
    <Modal open={Boolean(delivery)} onClose={onClose} title={`Start delivery · ${delivery?.orderNumber ?? ''}`}>
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-col gap-md"
      >
        {isUnpaid ? (
          <div className="rounded-control border border-amber bg-amber-tint p-md text-body-sm text-ink">
            <p className="font-semibold">Order is not fully paid</p>
            <p className="mt-xs text-ink-muted">
              Dispatch is blocked until payment is verified.
              {canOverridePayment ? ' As an Admin or Manager, you may override with a written reason.' : ''}
            </p>
            {canOverridePayment ? (
              <div className="mt-sm flex flex-col gap-sm">
                <label className="flex min-h-[44px] items-center gap-sm">
                  <input
                    type="checkbox"
                    checked={override}
                    onChange={(e) => setOverride(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Override payment requirement</span>
                </label>
                {override ? (
                  <TextField
                    label="Override reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Written reason for audit log"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-body-md text-ink-muted">
            Mark {delivery?.orderNumber} as on the way and notify the customer.
          </p>
        )}

        {error ? (
          <p role="alert" className="text-body-sm text-brick-text">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending || Boolean(isUnpaid && !override)}>
            {mutation.isPending ? 'Starting...' : 'Confirm start'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function HandToCarrierModal({
  delivery,
  canOverridePayment,
  onClose,
  onSaved,
}: {
  delivery: DispatchDeliveryItem | null;
  canOverridePayment: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [carrierName, setCarrierName] = useState('');
  const [parcelReference, setParcelReference] = useState('');
  const [stageName, setStageName] = useState('');
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!delivery) return;
    setCarrierName(delivery.carrierName ?? '');
    setParcelReference(delivery.parcelReference ?? '');
    setStageName(delivery.stageName ?? '');
    setOverride(false);
    setReason('');
    setError(null);
  }, [delivery]);

  const mutation = useMutation({
    mutationFn: () => {
      const parsed = handToCarrierSchema.safeParse({
        carrierName: carrierName.trim(),
        parcelReference: parcelReference.trim(),
        stageName: stageName.trim(),
        ...(override ? { paymentOverride: true, paymentOverrideReason: reason.trim() } : {}),
      });
      if (!parsed.success) {
        throw new Error(parsed.error.issues[0]?.message ?? 'Enter carrier, reference, and stage.');
      }
      return deliveriesService.handToCarrier(delivery!.id, parsed.data);
    },
    onSuccess: async (d) => {
      toast.show(`Parcel ${d.orderNumber} handed to carrier`);
      await onSaved();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Could not hand to carrier.');
    },
  });

  const isUnpaid = delivery && delivery.paymentStatus !== 'PAID';

  return (
    <Modal open={Boolean(delivery)} onClose={onClose} title={`Hand to carrier · ${delivery?.orderNumber ?? ''}`}>
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-col gap-md"
      >
        {isUnpaid ? (
          <div className="rounded-control border border-amber bg-amber-tint p-md text-body-sm text-ink">
            <p className="font-semibold">Order is not fully paid</p>
            <p className="mt-xs text-ink-muted">
              Dispatch is blocked until payment is verified.
              {canOverridePayment ? ' As an Admin or Manager, you may override with a written reason.' : ''}
            </p>
            {canOverridePayment ? (
              <div className="mt-sm flex flex-col gap-sm">
                <label className="flex min-h-[44px] items-center gap-sm">
                  <input
                    type="checkbox"
                    checked={override}
                    onChange={(e) => setOverride(e.target.checked)}
                    className="h-4 w-4"
                  />
                  <span>Override payment requirement</span>
                </label>
                {override ? (
                  <TextField
                    label="Override reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Written reason for audit log"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <TextField
          label="Carrier / shuttle name"
          value={carrierName}
          onChange={(e) => setCarrierName(e.target.value)}
          placeholder="e.g. Meru Shuttle"
        />
        <TextField
          label="Parcel reference"
          value={parcelReference}
          onChange={(e) => setParcelReference(e.target.value)}
          placeholder="e.g. MS-441"
        />
        <TextField
          label="Collection stage"
          value={stageName}
          onChange={(e) => setStageName(e.target.value)}
          placeholder="e.g. Chuka CBD"
        />

        {error ? (
          <p role="alert" className="text-body-sm text-brick-text">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending || Boolean(isUnpaid && !override)}>
            {mutation.isPending ? 'Saving...' : 'Confirm hand-over'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function FailDeliveryModal({
  delivery,
  onClose,
  onSaved,
}: {
  delivery: DispatchDeliveryItem | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [reason, setReason] = useState<DeliveryFailureReason>('CUSTOMER_UNREACHABLE');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReason('CUSTOMER_UNREACHABLE');
    setNote('');
    setError(null);
  }, [delivery]);

  const mutation = useMutation({
    mutationFn: () => deliveriesService.fail(delivery!.id, { reason, note: note.trim() || null }),
    onSuccess: async (d) => {
      toast.show(`Recorded failed attempt for ${d.orderNumber}`);
      await onSaved();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not record failed attempt.'),
  });

  return (
    <Modal open={Boolean(delivery)} onClose={onClose} title={`Could not deliver · ${delivery?.orderNumber ?? ''}`}>
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          setError(null);
          mutation.mutate();
        }}
        className="flex flex-col gap-md"
      >
        <SelectField
          label="Reason"
          value={reason}
          onChange={(e) => setReason(e.target.value as DeliveryFailureReason)}
          options={DELIVERY_FAILURE_REASONS.map((r) => ({ value: r, label: FAILURE_LABELS[r] }))}
        />
        <TextField
          label="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Extra details for follow-up"
        />
        {error ? (
          <p role="alert" className="text-body-sm text-brick-text">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-sm">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
