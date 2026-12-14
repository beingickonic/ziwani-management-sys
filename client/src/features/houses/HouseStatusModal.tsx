import type { HouseItem, HouseStatus } from '@ziwani/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Modal, useToast } from '../../components';
import { ApiError } from '../../lib/api';
import { housesService } from '../../services/houses';
import { HOUSE_STATUS_LABEL } from './houseLabels';

const STATUS_EFFECT: Record<HouseStatus, string> = {
  ACTIVE: 'Active houses can receive new flock placements.',
  MAINTENANCE: 'Houses under maintenance cannot receive new flock placements until reactivated.',
  INACTIVE: 'Inactive houses are archived from operations and cannot receive new flock placements.',
};

export function HouseStatusModal({
  house,
  targetStatus,
  onClose,
}: {
  house: HouseItem;
  targetStatus: HouseStatus | null;
  onClose: () => void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [targetStatus]);

  const mutation = useMutation({
    mutationFn: (status: HouseStatus) => housesService.changeStatus(house.id, status),
    onSuccess: (saved) => {
      toast.show(`House ${saved.code} marked ${HOUSE_STATUS_LABEL[saved.status].toLowerCase()}`);
      void queryClient.invalidateQueries({ queryKey: ['houses'] });
      void queryClient.invalidateQueries({ queryKey: ['houses-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['house', house.id] });
      onClose();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not change house status.'),
  });

  if (!targetStatus) return null;

  return (
    <Modal
      open={!!targetStatus}
      onClose={onClose}
      title={`Set ${house.code} to ${HOUSE_STATUS_LABEL[targetStatus]}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={mutation.isPending}
            onClick={() => {
              if (mutation.isPending) return;
              setError(null);
              mutation.mutate(targetStatus);
            }}
          >
            {mutation.isPending ? 'Updating' : `Confirm ${HOUSE_STATUS_LABEL[targetStatus].toLowerCase()}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-md">
        <p className="text-body-md text-ink">{STATUS_EFFECT[targetStatus]}</p>
        {targetStatus !== 'ACTIVE' && house.activeFlockCount > 0 ? (
          <p className="rounded-control border border-grain-amber bg-grain-amber-tint px-md py-sm text-body-md text-grain-amber-text">
            This house currently has {house.activeFlockCount} active flock(s). Transfer or close active flocks before changing status.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-control border border-brick bg-brick-tint px-md py-sm text-body-md text-brick-text">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
