import { createContext, useContext } from 'react';

import { AppJSONData } from '../common/types';

export interface AppContextValue {
  jsonData: AppJSONData;
}

export const AppContext = createContext<AppContextValue>({ jsonData: {} });

export const useAppContext = () => useContext(AppContext);
