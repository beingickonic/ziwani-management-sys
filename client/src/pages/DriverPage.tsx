import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DELIVERY_FAILURE_REASONS,
  type DeliveryFailureReason,
  type DriverDeliveryItem,
} from '@ziwani/shared';
import { ApiError } from '../lib/api';
import { formatDateTime, formatNumber } from '../lib/format';
import { driverService } from '../services/driver';
import { Button, Modal, StatusDot } from '../components';

type DriverTab = 'ACTIVE' | 'HISTORY';

const FAILURE_REASON_OPTIONS: Array<{ value: DeliveryFailureReason; label: string }> = [
  { value: 'CUSTOMER_UNREACHABLE', label: 'Customer unreachable' },
  { value: 'WRONG_ADDRESS', label: 'Wrong address' },
  { value: 'REFUSED', label: 'Customer refused' },
  { value: 'OTHER', label: 'Other' },
];

const ACTIVE_STATUS_RANK: Record<string, number> = {
  ON_ROUTE: 0,
  ASSIGNED: 1,
  PROBLEM: 2,
};

function isNetworkFailure(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0;
  }
  return true;
}

function mapActionError(err: unknown): { message: string; shouldRefresh: boolean } {
  if (isNetworkFailure(err)) {
    return { message: 'No connection. Tap to try again', shouldRefresh: false };
  }
  if (err instanceof ApiError) {
    if (err.status === 404) {
      return { message: 'This delivery was changed by the dispatcher', shouldRefresh: true };
    }
    if (err.status === 409) {
      if (/cancelled/i.test(err.message)) {
        return { message: 'This delivery was changed by the dispatcher', shouldRefresh: true };
      }
      if (/fully paid/i.test(err.message)) {
        return { message: 'This order is not marked as paid yet. Ask the dispatcher.', shouldRefresh: false };
      }
    }
    return { message: err.message, shouldRefresh: false };
  }
  return { message: 'Something went wrong. Please try again.', shouldRefresh: false };
}

function buildMapsUrl(delivery: DriverDeliveryItem): string | null {
  const queryParts = [delivery.deliveryAddress, delivery.zoneName].filter(
    (part): part is string => Boolean(part && part.trim()),
  );
  if (queryParts.length === 0) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryParts.join(', '))}`;
}

export function DriverPage() {
  const [tab, setTab] = useState<DriverTab>('ACTIVE');
  const [deliveries, setDeliveries] = useState<DriverDeliveryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Record<number, boolean>>({});
  const [cardErrors, setCardErrors] = useState<Record<number, string>>({});
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [confirmDeliver, setConfirmDeliver] = useState<DriverDeliveryItem | null>(null);
  const [failTarget, setFailTarget] = useState<DriverDeliveryItem | null>(null);
  const [failReason, setFailReason] = useState<DeliveryFailureReason>(DELIVERY_FAILURE_REASONS[0]);
  const [failNote, setFailNote] = useState('');
  const [failError, setFailError] = useState<string | null>(null);
  const [carrierTarget, setCarrierTarget] = useState<DriverDeliveryItem | null>(null);
  const [carrierName, setCarrierName] = useState('');
  const [parcelReference, setParcelReference] = useState('');
  const [stageName, setStageName] = useState('');
  const [carrierError, setCarrierError] = useState<string | null>(null);

  const inFlightRef = useRef<Set<number>>(new Set());

  const loadDeliveries = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const list = await driverService.listDeliveries();
      setDeliveries(list);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        isNetworkFailure(err)
          ? 'No connection. Tap to try again'
          : err instanceof Error
            ? err.message
            : 'Failed to load deliveries.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDeliveries(true);
  }, [loadDeliveries]);

  useEffect(() => {
    const onFocus = () => {
      void loadDeliveries(false);
    };
    window.addEventListener('focus', onFocus);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadDeliveries(false);
      }
    }, 60_000);

    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(interval);
    };
  }, [loadDeliveries]);

  const activeDeliveries = useMemo(() => {
    return deliveries
      .filter((d) => d.status === 'ASSIGNED' || d.status === 'ON_ROUTE' || d.status === 'PROBLEM')
      .sort((a, b) => {
        const rankDiff = (ACTIVE_STATUS_RANK[a.status] ?? 9) - (ACTIVE_STATUS_RANK[b.status] ?? 9);
        if (rankDiff !== 0) return rankDiff;
        return b.id - a.id;
      });
  }, [deliveries]);

  const historyDeliveries = useMemo(() => {
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return deliveries
      .filter((d) => {
        const isCompletedOrFailed =
          d.status === 'DELIVERED' ||
          d.status === 'COLLECTED' ||
          d.status === 'HANDED_TO_CARRIER' ||
          d.status === 'PROBLEM' ||
          d.attemptCount > 0;
        if (!isCompletedOrFailed) return false;
        const ts = new Date(d.completedAt ?? d.deliveredAt ?? d.dispatchedAt ?? d.createdAt).getTime();
        return Number.isFinite(ts) ? ts >= cutoff : true;
      })
      .sort((a, b) => {
        const tsA = new Date(a.completedAt ?? a.deliveredAt ?? a.dispatchedAt ?? a.createdAt).getTime();
        const tsB = new Date(b.completedAt ?? b.deliveredAt ?? b.dispatchedAt ?? b.createdAt).getTime();
        return tsB - tsA;
      });
  }, [deliveries]);

  async function runAction(deliveryId: number, action: () => Promise<unknown>): Promise<boolean> {
    if (inFlightRef.current.has(deliveryId)) return false;
    inFlightRef.current.add(deliveryId);
    setPendingIds((prev) => ({ ...prev, [deliveryId]: true }));
    setActionBanner(null);
    setCardErrors((prev) => {
      const next = { ...prev };
      delete next[deliveryId];
      return next;
    });

    try {
      await action();
      await loadDeliveries(false);
      return true;
    } catch (err) {
      const mapped = mapActionError(err);
      if (mapped.shouldRefresh) {
        setActionBanner(mapped.message);
        await loadDeliveries(false);
      } else {
        setCardErrors((prev) => ({ ...prev, [deliveryId]: mapped.message }));
      }
      return false;
    } finally {
      inFlightRef.current.delete(deliveryId);
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[deliveryId];
        return next;
      });
    }
  }

  async function handleStart(delivery: DriverDeliveryItem) {
    await runAction(delivery.id, () => driverService.startDelivery(delivery.id));
  }

  async function handleConfirmDelivered() {
    if (!confirmDeliver) return;
    const ok = await runAction(confirmDeliver.id, () => driverService.markDelivered(confirmDeliver.id));
    if (ok) {
      setConfirmDeliver(null);
    }
  }

  function openFailModal(delivery: DriverDeliveryItem) {
    setFailTarget(delivery);
    setFailReason(DELIVERY_FAILURE_REASONS[0]);
    setFailNote('');
    setFailError(null);
  }

  async function handleFailSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!failTarget) return;
    if (inFlightRef.current.has(failTarget.id)) return;

    inFlightRef.current.add(failTarget.id);
    setPendingIds((prev) => ({ ...prev, [failTarget.id]: true }));
    setFailError(null);

    try {
      await driverService.failDelivery(failTarget.id, {
        reason: failReason,
        ...(failNote.trim() ? { note: failNote.trim() } : {}),
      });
      setFailTarget(null);
      setFailNote('');
      await loadDeliveries(false);
    } catch (err) {
      const mapped = mapActionError(err);
      setFailError(mapped.message);
      if (mapped.shouldRefresh) {
        setFailTarget(null);
        setActionBanner(mapped.message);
        await loadDeliveries(false);
      }
    } finally {
      inFlightRef.current.delete(failTarget.id);
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[failTarget.id];
        return next;
      });
    }
  }

  function openCarrierModal(delivery: DriverDeliveryItem) {
    setCarrierTarget(delivery);
    setCarrierName('');
    setParcelReference('');
    setStageName(delivery.zoneName ?? '');
    setCarrierError(null);
  }

  async function handleCarrierSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!carrierTarget) return;
    if (inFlightRef.current.has(carrierTarget.id)) return;

    const trimmedCarrier = carrierName.trim();
    const trimmedRef = parcelReference.trim();
    const trimmedStage = stageName.trim();
    if (!trimmedCarrier || !trimmedRef || !trimmedStage) {
      setCarrierError('Enter the carrier or vehicle, receipt reference, and stage.');
      return;
    }

    inFlightRef.current.add(carrierTarget.id);
    setPendingIds((prev) => ({ ...prev, [carrierTarget.id]: true }));
    setCarrierError(null);

    try {
      await driverService.handToCarrier(carrierTarget.id, {
        carrierName: trimmedCarrier,
        parcelReference: trimmedRef,
        stageName: trimmedStage,
      });
      setCarrierTarget(null);
      await loadDeliveries(false);
    } catch (err) {
      const mapped = mapActionError(err);
      setCarrierError(mapped.message);
      if (mapped.shouldRefresh) {
        setCarrierTarget(null);
        setActionBanner(mapped.message);
        await loadDeliveries(false);
      }
    } finally {
      inFlightRef.current.delete(carrierTarget.id);
      setPendingIds((prev) => {
        const next = { ...prev };
        delete next[carrierTarget.id];
        return next;
      });
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-md pb-24">
      <header className="flex items-center justify-between gap-sm">
        <div>
          <h1 className="text-h2 font-semibold text-ink">
            {tab === 'ACTIVE' ? 'My deliveries' : 'History'}
          </h1>
          <p className="text-body-sm text-ink-muted">
            {tab === 'ACTIVE' ? 'Assigned deliveries' : 'Completed and failed in the last 30 days'}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="min-h-[44px]"
          onClick={() => void loadDeliveries(false)}
          disabled={loading}
        >
          Refresh
        </Button>
      </header>

      {actionBanner ? (
        <div
          role="alert"
          className="rounded-md border border-brick/40 bg-brick-tint p-md text-body-sm text-brick-text"
        >
          {actionBanner}
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-brick/40 bg-brick-tint p-md text-body-sm text-brick-text"
        >
          <p>{loadError}</p>
          <Button
            type="button"
            variant="secondary"
            className="mt-sm min-h-[44px] w-full"
            onClick={() => void loadDeliveries(true)}
          >
            Tap to try again
          </Button>
        </div>
      ) : null}

      {loading && deliveries.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-lg text-center text-body-sm text-ink-muted">
          Loading deliveries…
        </div>
      ) : tab === 'ACTIVE' ? (
        activeDeliveries.length === 0 ? (
          <div className="rounded-md border border-border bg-surface p-lg text-center text-body-sm text-ink-muted">
            No deliveries assigned to you right now.
          </div>
        ) : (
          <ul className="flex flex-col gap-md">
            {activeDeliveries.map((d) => {
              const isPending = Boolean(pendingIds[d.id]);
              const cardError = cardErrors[d.id];
              const mapsUrl = buildMapsUrl(d);

              return (
                <li
                  key={d.id}
                  className="flex flex-col gap-sm rounded-md border border-border bg-surface p-md shadow-sm"
                >
                  <div className="flex items-start justify-between gap-sm">
                    <div>
                      <p className="text-body-md font-semibold text-ink">{d.orderNumber}</p>
                      <p className="text-body-sm font-medium text-ink">{d.customerName}</p>
                    </div>
                    <StatusDot
                      tone={d.status === 'ON_ROUTE' ? 'green' : d.status === 'PROBLEM' ? 'brick' : 'amber'}
                      label={d.status === 'ON_ROUTE' ? 'On route' : d.status === 'PROBLEM' ? 'Problem' : 'Assigned'}
                    />
                  </div>

                  <div className="flex flex-col gap-xs text-body-sm text-ink">
                    {d.zoneName ? (
                      <p>
                        <span className="text-ink-muted">Zone: </span>
                        {d.zoneName}
                      </p>
                    ) : null}
                    {d.deliveryAddress ? (
                      <p>
                        <span className="text-ink-muted">Address: </span>
                        {d.deliveryAddress}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-sm bg-paper p-sm text-body-sm text-ink">
                    <p className="font-medium text-ink">Items</p>
                    <ul className="mt-xs flex flex-col gap-0.5">
                      {d.items.map((item, idx) => (
                        <li key={`${d.id}-item-${idx}`}>
                          {item.quantityUnits} × {item.name} ({item.saleUnitLabel})
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-sm border border-border bg-paper p-sm text-body-sm">
                    <p className="font-medium text-ink">
                      Transport fee: KSh {formatNumber(Math.round(d.deliveryFeeMinor / 100))}
                    </p>
                    {d.zoneDescription ? (
                      <p className="mt-xs text-label-sm text-ink-muted">{d.zoneDescription}</p>
                    ) : null}
                  </div>

                  {d.dispatcherNote ? (
                    <div className="rounded-sm border border-border bg-surface p-sm text-body-sm text-ink">
                      <span className="font-medium">Dispatcher note: </span>
                      {d.dispatcherNote}
                    </div>
                  ) : null}

                  {d.failureReason ? (
                    <p className="text-body-sm text-brick-text">
                      Previous attempt: {d.failureReason}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-sm">
                    {d.customerPhone ? (
                      <a
                        href={`tel:${d.customerPhone.replace(/\s+/g, '')}`}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-sm border border-border bg-surface px-md text-body-sm font-medium text-pine underline"
                      >
                        Call {d.customerPhone}
                      </a>
                    ) : null}
                    {mapsUrl ? (
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-sm border border-border bg-surface px-md text-body-sm font-medium text-pine underline"
                      >
                        Open in Maps
                      </a>
                    ) : null}
                  </div>

                  {cardError ? (
                    <div
                      role="alert"
                      className="rounded-sm border border-brick/40 bg-brick-tint p-sm text-body-sm text-brick-text"
                    >
                      {cardError}
                    </div>
                  ) : null}

                  {d.deliveryMode === 'PARCEL' ? (
                    d.status === 'ASSIGNED' || d.status === 'PROBLEM' ? (
                      <div className="flex flex-col gap-xs pt-xs">
                        <Button
                          type="button"
                          className="min-h-[48px] w-full"
                          disabled={isPending}
                          onClick={() => openCarrierModal(d)}
                        >
                          Hand to carrier
                        </Button>
                        {d.status === 'ASSIGNED' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            className="min-h-[48px] w-full"
                            disabled={isPending}
                            onClick={() => openFailModal(d)}
                          >
                            Could not deliver
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-body-sm text-ink-muted">
                        Waiting for dispatcher update.
                      </p>
                    )
                  ) : d.status === 'ASSIGNED' ? (
                    <div className="flex flex-col gap-xs pt-xs">
                      <Button
                        type="button"
                        className="min-h-[48px] w-full"
                        disabled={isPending}
                        onClick={() => void handleStart(d)}
                      >
                        {isPending ? 'Starting…' : 'Start delivery'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[48px] w-full"
                        disabled={isPending}
                        onClick={() => openFailModal(d)}
                      >
                        Could not deliver
                      </Button>
                    </div>
                  ) : d.status === 'ON_ROUTE' ? (
                    <div className="flex flex-col gap-xs pt-xs">
                      <Button
                        type="button"
                        className="min-h-[48px] w-full"
                        disabled={isPending}
                        onClick={() => setConfirmDeliver(d)}
                      >
                        {isPending ? 'Confirming…' : 'Mark delivered'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[48px] w-full"
                        disabled={isPending}
                        onClick={() => openFailModal(d)}
                      >
                        Could not deliver
                      </Button>
                    </div>
                  ) : (
                    <p className="text-body-sm text-ink-muted">
                      Reported as a problem. Waiting for dispatcher update.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : historyDeliveries.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-lg text-center text-body-sm text-ink-muted">
          No deliveries in the last 30 days.
        </div>
      ) : (
        <ul className="flex flex-col gap-sm">
          {historyDeliveries.map((d) => {
            const isCompleted =
              d.status === 'DELIVERED' || d.status === 'COLLECTED' || d.status === 'HANDED_TO_CARRIER';
            const dateIso = d.completedAt ?? d.deliveredAt ?? d.dispatchedAt ?? d.createdAt;
            return (
              <li
                key={`history-${d.id}`}
                className="flex flex-col gap-xs rounded-md border border-border bg-surface p-md"
              >
                <div className="flex items-start justify-between gap-sm">
                  <div>
                    <p className="font-semibold text-ink">{d.orderNumber}</p>
                    <p className="text-label-sm text-ink-muted">{formatDateTime(dateIso)}</p>
                  </div>
                  <StatusDot
                    tone={d.status === 'HANDED_TO_CARRIER' ? 'amber' : isCompleted ? 'green' : 'brick'}
                    label={
                      d.status === 'DELIVERED'
                        ? 'Delivered'
                        : d.status === 'COLLECTED'
                          ? 'Collected'
                          : d.status === 'HANDED_TO_CARRIER'
                            ? 'Handed to carrier'
                            : 'Failed'
                    }
                  />
                </div>
                <p className="text-body-sm text-ink">
                  {d.customerFirstName} · {d.zoneName ?? '—'}
                </p>
                {!isCompleted && d.failureReason ? (
                  <p className="text-label-sm text-brick-text">{d.failureReason}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <nav
        aria-label="Driver navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface px-md py-xs lg:left-sidebar-width"
      >
        <div className="mx-auto grid max-w-lg grid-cols-2 gap-sm">
          <button
            type="button"
            onClick={() => setTab('ACTIVE')}
            className={`min-h-[48px] rounded-sm px-md text-body-sm font-semibold ${
              tab === 'ACTIVE' ? 'bg-pine text-white' : 'bg-paper text-ink'
            }`}
            aria-current={tab === 'ACTIVE' ? 'page' : undefined}
          >
            My deliveries
          </button>
          <button
            type="button"
            onClick={() => setTab('HISTORY')}
            className={`min-h-[48px] rounded-sm px-md text-body-sm font-semibold ${
              tab === 'HISTORY' ? 'bg-pine text-white' : 'bg-paper text-ink'
            }`}
            aria-current={tab === 'HISTORY' ? 'page' : undefined}
          >
            History
          </button>
        </div>
      </nav>

      <Modal
        open={Boolean(confirmDeliver)}
        title="Confirm delivery"
        onClose={() => {
          if (confirmDeliver && pendingIds[confirmDeliver.id]) return;
          setConfirmDeliver(null);
        }}
      >
        {confirmDeliver ? (
          <div className="flex flex-col gap-md">
            <p className="text-body-sm text-ink">
              Mark order <strong>{confirmDeliver.orderNumber}</strong> for{' '}
              <strong>{confirmDeliver.customerName}</strong> as delivered?
            </p>
            {cardErrors[confirmDeliver.id] ? (
              <p role="alert" className="text-body-sm text-brick-text">
                {cardErrors[confirmDeliver.id]}
              </p>
            ) : null}
            <div className="flex flex-col gap-xs">
              <Button
                type="button"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[confirmDeliver.id])}
                onClick={() => void handleConfirmDelivered()}
              >
                {pendingIds[confirmDeliver.id] ? 'Confirming…' : 'Confirm delivered'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[confirmDeliver.id])}
                onClick={() => setConfirmDeliver(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(failTarget)}
        title="Could not deliver"
        onClose={() => {
          if (failTarget && pendingIds[failTarget.id]) return;
          setFailTarget(null);
        }}
      >
        {failTarget ? (
          <form onSubmit={handleFailSubmit} className="flex flex-col gap-md">
            <p className="text-body-sm text-ink-muted">
              Order {failTarget.orderNumber} — {failTarget.customerName}
            </p>
            <div>
              <label htmlFor="driver-fail-reason" className="mb-xs block text-label-md font-medium text-ink">
                Reason
              </label>
              <select
                id="driver-fail-reason"
                value={failReason}
                onChange={(e) => setFailReason(e.target.value as DeliveryFailureReason)}
                className="min-h-[44px] w-full rounded-sm border border-border bg-surface px-sm text-body-sm text-ink"
              >
                {FAILURE_REASON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="driver-fail-note" className="mb-xs block text-label-md font-medium text-ink">
                Note (optional)
              </label>
              <textarea
                id="driver-fail-note"
                value={failNote}
                onChange={(e) => setFailNote(e.target.value)}
                rows={3}
                placeholder="Add details for the dispatcher"
                className="w-full rounded-sm border border-border bg-surface p-sm text-body-sm text-ink"
              />
            </div>
            {failError ? (
              <p role="alert" className="text-body-sm text-brick-text">
                {failError}
              </p>
            ) : null}
            <div className="flex flex-col gap-xs">
              <Button
                type="submit"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[failTarget.id])}
              >
                {pendingIds[failTarget.id] ? 'Submitting…' : 'Submit report'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[failTarget.id])}
                onClick={() => setFailTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(carrierTarget)}
        title="Hand to carrier"
        onClose={() => {
          if (carrierTarget && pendingIds[carrierTarget.id]) return;
          setCarrierTarget(null);
        }}
      >
        {carrierTarget ? (
          <form onSubmit={handleCarrierSubmit} className="flex flex-col gap-md">
            <p className="text-body-sm text-ink-muted">
              Order {carrierTarget.orderNumber} — {carrierTarget.customerName}
            </p>
            <div>
              <label htmlFor="driver-carrier-name" className="mb-xs block text-label-md font-medium text-ink">
                Carrier or vehicle
              </label>
              <input
                id="driver-carrier-name"
                type="text"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                placeholder="e.g. Meru Shuttle KCA 123A"
                className="min-h-[44px] w-full rounded-sm border border-border bg-surface px-sm text-body-sm text-ink"
              />
            </div>
            <div>
              <label htmlFor="driver-parcel-ref" className="mb-xs block text-label-md font-medium text-ink">
                Parcel or receipt reference
              </label>
              <input
                id="driver-parcel-ref"
                type="text"
                value={parcelReference}
                onChange={(e) => setParcelReference(e.target.value)}
                placeholder="e.g. MS-4821"
                className="min-h-[44px] w-full rounded-sm border border-border bg-surface px-sm text-body-sm text-ink"
              />
            </div>
            <div>
              <label htmlFor="driver-stage-name" className="mb-xs block text-label-md font-medium text-ink">
                Stage
              </label>
              <input
                id="driver-stage-name"
                type="text"
                value={stageName}
                onChange={(e) => setStageName(e.target.value)}
                placeholder="e.g. Chuka Stage"
                className="min-h-[44px] w-full rounded-sm border border-border bg-surface px-sm text-body-sm text-ink"
              />
            </div>
            {carrierError ? (
              <p role="alert" className="text-body-sm text-brick-text">
                {carrierError}
              </p>
            ) : null}
            <div className="flex flex-col gap-xs">
              <Button
                type="submit"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[carrierTarget.id])}
              >
                {pendingIds[carrierTarget.id] ? 'Saving…' : 'Confirm handover'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="min-h-[48px] w-full"
                disabled={Boolean(pendingIds[carrierTarget.id])}
                onClick={() => setCarrierTarget(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
