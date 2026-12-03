import { createContext, useContext } from 'react';

import { Collector } from '../../../gen/collector/v2/collector_pb';

export interface InventoryContextValue {
  canWrite: boolean;
  allowSelect: boolean;
  isSelected: (id: string) => boolean;
  toggleSelected: (id: string) => void;
  /** Opens the collector detail drawer, optionally on a given tab / attribute action. */
  openCollector: (id: string, extraParams?: Record<string, string>) => void;
  requestDelete: (collector: Collector) => void;
  activeCollectorId: string | null;
}

export const InventoryContext = createContext<InventoryContextValue>({
  canWrite: false,
  allowSelect: false,
  isSelected: () => false,
  toggleSelected: () => {},
  openCollector: () => {},
  requestDelete: () => {},
  activeCollectorId: null,
});

export const useInventoryContext = () => useContext(InventoryContext);
