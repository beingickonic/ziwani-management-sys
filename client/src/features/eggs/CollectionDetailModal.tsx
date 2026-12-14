import type { EggCollectionItem } from '@ziwani/shared';
import { Link } from 'react-router-dom';
import { Button, Modal } from '../../components';
import { formatDate, formatNumber } from '../../lib/format';

export function CollectionDetailModal({
  collection,
  open,
  canEdit,
  onEdit,
  onClose,
}: {
  collection: EggCollectionItem | null;
  open: boolean;
  canEdit: boolean;
  onEdit: (c: EggCollectionItem) => void;
  onClose: () => void;
}) {
  if (!collection) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Egg collection — ${collection.flockReference}`}
      description={`Collected on ${formatDate(collection.collectionDate)} in ${collection.houseCode} (${collection.houseName}).`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {canEdit ? (
            <Button
              onClick={() => {
                onClose();
                onEdit(collection);
              }}
            >
              Edit grades
            </Button>
          ) : null}
        </>
      }
    >
      <dl className="grid grid-cols-2 gap-md text-body-md">
        <div>
          <dt className="text-label-sm text-ink-muted">Flock</dt>
          <dd className="mt-xs">
            <Link to={`/flocks/${collection.flockId}`} className="font-medium text-pine underline">
              {collection.flockReference} — {collection.flockName}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">House</dt>
          <dd className="mt-xs">
            <Link to={`/houses/${collection.houseId}`} className="text-pine underline">
              {collection.houseCode} — {collection.houseName}
            </Link>
          </dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Normal eggs</dt>
          <dd className="mt-xs tabular-nums">{formatNumber(collection.normalEggs)}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Small eggs</dt>
          <dd className="mt-xs tabular-nums">{formatNumber(collection.smallEggs)}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Cracked eggs</dt>
          <dd className="mt-xs tabular-nums">{formatNumber(collection.crackedEggs)}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Damaged eggs</dt>
          <dd className="mt-xs tabular-nums">{formatNumber(collection.damagedEggs)}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Total collected</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">{formatNumber(collection.totalEggs)}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Laying rate</dt>
          <dd className="mt-xs text-numeric-stat text-ink tabular-nums">
            {collection.layingRatePct !== null
              ? `${collection.layingRatePct}% (${formatNumber(collection.liveBirdsAtCollection)} birds)`
              : 'N/A'}
          </dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Recorded by</dt>
          <dd className="mt-xs">{collection.recordedByName}</dd>
        </div>
        <div>
          <dt className="text-label-sm text-ink-muted">Notes</dt>
          <dd className="mt-xs">{collection.notes ?? '-'}</dd>
        </div>
      </dl>
    </Modal>
  );
}
