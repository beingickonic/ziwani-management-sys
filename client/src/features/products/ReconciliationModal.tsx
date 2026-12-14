import { useMutation } from '@tanstack/react-query';
import type { ProductReconciliationReport } from '@ziwani/shared';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Modal, StatusDot } from '../../components';
import { ApiError } from '../../lib/api';
import { formatDate, formatNumber } from '../../lib/format';
import { productsService } from '../../services/products';

interface ReconciliationModalProps {
  open: boolean;
  onClose: () => void;
}

export function ReconciliationModal({ open, onClose }: ReconciliationModalProps) {
  const [report, setReport] = useState<ProductReconciliationReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: productsService.reconcile,
    onSuccess: (data) => {
      setReport(data);
      setError(null);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Could not run stock reconciliation.');
    },
  });

  useEffect(() => {
    if (open) {
      setReport(null);
      setError(null);
      mutation.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Stock ledger reconciliation"
      description="Read-only verification comparing cached product stock against ledger movements and source egg allocations."
      footer={
        <>
          <Button variant="secondary" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? 'Checking...' : 'Re-check'}
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      {mutation.isPending && !report ? (
        <p className="text-body-md text-ink-muted" role="status">
          Running read-only stock reconciliation...
        </p>
      ) : null}

      {error ? (
        <div className="rounded-control border border-brick bg-brick/5 px-md py-sm text-body-md text-brick-text" role="alert">
          {error}
        </div>
      ) : null}

      {report ? (
        <div className="flex flex-col gap-md">
          <div
            className={
              report.isReconciled
                ? 'flex items-start gap-sm rounded-control border border-field/40 bg-field/10 p-md'
                : 'flex items-start gap-sm rounded-control border border-brick/40 bg-brick/10 p-md'
            }
          >
            {report.isReconciled ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-field" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-brick" />
            )}
            <div className="min-w-0">
              <p className="text-label-md font-semibold text-ink">
                {report.isReconciled
                  ? 'All balances and source allocations are reconciled'
                  : `${report.discrepanciesCount} discrepancy(ies) detected`}
              </p>
              <p className="mt-xs text-body-sm text-ink-muted">
                Checked {formatNumber(report.totalProductsChecked)} product(s) and{' '}
                {formatNumber(report.totalEggCollectionsChecked)} egg collection(s). Read-only check; no records were modified.
              </p>
            </div>
          </div>

          {report.mismatches.length > 0 ? (
            <div className="flex flex-col gap-sm">
              <h3 className="text-label-md font-semibold text-ink">Product balance mismatches</h3>
              {report.mismatches.map((m) => (
                <div key={m.productId} className="rounded-control border border-border bg-surface-subtle p-md text-body-sm">
                  <div className="flex items-center justify-between gap-sm">
                    <span className="font-semibold text-ink">
                      {m.sku} — {m.name}
                    </span>
                    <StatusDot tone="brick" label="Mismatch" />
                  </div>
                  <p className="mt-xs text-ink-muted">
                    Cached: <strong>{formatNumber(m.cachedAvailableUnits)}</strong> · Ledger-derived:{' '}
                    <strong>{formatNumber(m.ledgerDerivedUnits)}</strong>
                  </p>
                  <p className="mt-xs text-brick-text">{m.details}</p>
                </div>
              ))}
            </div>
          ) : null}

          {report.eggCollectionDiscrepancies.length > 0 ? (
            <div className="flex flex-col gap-sm">
              <h3 className="text-label-md font-semibold text-ink">Egg source allocation discrepancies</h3>
              {report.eggCollectionDiscrepancies.map((d) => (
                <div key={d.eggCollectionId} className="rounded-control border border-border bg-surface-subtle p-md text-body-sm">
                  <div className="flex items-center justify-between gap-sm">
                    <span className="font-semibold text-ink">
                      Collection #{d.eggCollectionId} ({d.flockReference}, {formatDate(d.collectionDate)})
                    </span>
                    <StatusDot tone="brick" label="Discrepancy" />
                  </div>
                  <p className="mt-xs text-ink-muted">
                    Eligible: <strong>{formatNumber(d.eligibleEggs)}</strong> · Net allocated:{' '}
                    <strong>{formatNumber(d.netAllocatedEggs)}</strong>
                  </p>
                  <p className="mt-xs text-brick-text">{d.issue}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
