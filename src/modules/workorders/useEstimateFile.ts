import { useEffect, useMemo } from 'react';
import { useCollection } from '@/data/db';
import { ensureEstimatingSeeded, estClients, estimates, materials } from '@/modules/estimating/stores';
import { useEstSettings } from '@/modules/estimating/ui';
import { estimateFile, type EstimateFile } from './fromEstimate';
import type { WorkOrder } from './types';

/** The estimate a work order was built from, read for the production file; null when the order has none (made by hand). */
export function useEstimateFile(wo: WorkOrder | undefined): { file: EstimateFile | null; loading: boolean } {
  const { rows: ests, loading } = useCollection(estimates);
  const { rows: mats } = useCollection(materials);
  const { rows: clients } = useCollection(estClients);
  const settings = useEstSettings();
  useEffect(() => {
    void ensureEstimatingSeeded();
  }, []);
  const estimate = ests.find((e) => e.id === wo?.estimateId);
  const file = useMemo(() => (estimate ? estimateFile(estimate, { materials: mats, settings, clients }) : null), [estimate, mats, settings, clients]);
  return { file, loading };
}
