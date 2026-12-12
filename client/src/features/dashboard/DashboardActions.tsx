import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useToast } from '../../components';
import { getMockToday } from '../../lib/mockToday';
import { RecordEggsModal, type HouseOption } from './RecordEggsModal';
import { RecordWeightModal } from './RecordWeightModal';

interface Actions {
  openRecordEggs: (houseId?: string) => void;
  openRecordWeight: (houseId?: string) => void;
  /** Quick-add entries whose modules do not exist yet. */
  notBuilt: () => void;
}

const ActionsContext = createContext<Actions | null>(null);

/** Hosts the dialogs that the Add menu and the Today page both open. */
export function DashboardActionsProvider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [eggs, setEggs] = useState<{ open: boolean; houseId?: string | undefined }>({ open: false });
  const [weight, setWeight] = useState<{ open: boolean; houseId?: string | undefined }>({ open: false });

  // Demonstration houses until the houses module exists.
  const houses = useMemo(() => getMockToday().houses, []);
  const layerOptions: HouseOption[] = houses.filter((h) => h.kind === 'LAYER').map((h) => ({ value: h.id, label: h.code }));
  const broilerOptions: HouseOption[] = houses.filter((h) => h.kind === 'BROILER').map((h) => ({ value: h.id, label: h.code }));

  const openRecordEggs = useCallback((houseId?: string) => setEggs({ open: true, houseId }), []);
  const openRecordWeight = useCallback((houseId?: string) => setWeight({ open: true, houseId }), []);
  const notBuilt = useCallback(() => toast.show('This module is not built yet.', 'info'), [toast]);
  const value = useMemo(() => ({ openRecordEggs, openRecordWeight, notBuilt }), [openRecordEggs, openRecordWeight, notBuilt]);

  return (
    <ActionsContext.Provider value={value}>
      {children}
      <RecordEggsModal open={eggs.open} houseId={eggs.houseId} houses={layerOptions} onClose={() => setEggs({ open: false })} />
      <RecordWeightModal open={weight.open} houseId={weight.houseId} houses={broilerOptions} onClose={() => setWeight({ open: false })} />
    </ActionsContext.Provider>
  );
}

export function useDashboardActions(): Actions {
  const ctx = useContext(ActionsContext);
  if (!ctx) throw new Error('useDashboardActions must be used inside DashboardActionsProvider');
  return ctx;
}
