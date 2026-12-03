import { createContext, useContext } from 'react';

import { Collector } from '../../gen/collector/v2/collector_pb';
import { CollectorDetailData } from './hooks/useCollectorDetailData';

export type CollectorDetailContextValue = CollectorDetailData & {
  collectorId: string;
  collector: Collector;
};

export const CollectorDetailContext = createContext<CollectorDetailContextValue | null>(null);

export function useCollectorDetail(): CollectorDetailContextValue {
  const value = useContext(CollectorDetailContext);
  if (!value) {
    throw new Error('useCollectorDetail can only be called from within the collector detail drawer');
  }
  return value;
}
