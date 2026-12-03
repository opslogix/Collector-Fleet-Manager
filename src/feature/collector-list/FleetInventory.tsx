import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { CollectorDetailDrawer } from '../collector-detail/CollectorDetailDrawer';
import { CollectorList } from './components/CollectorList';
import { InstallAlloyModal } from './components/modals/InstallAlloyModal';
import { COLLECTOR_ID_PARAM } from './constants';

/** The Inventory tab: the collector list, with the collector detail drawer opened through `?collector_id=`. */
const FleetInventory = () => {
  const [params] = useSearchParams();
  const collectorId = params.get(COLLECTOR_ID_PARAM);
  const [showInstall, setShowInstall] = useState(false);

  return (
    <div data-testid="fleet-inventory">
      <CollectorList onInstallAlloyClick={() => setShowInstall(true)} />
      {collectorId && <CollectorDetailDrawer key={collectorId} collectorId={collectorId} />}
      {showInstall && <InstallAlloyModal onClose={() => setShowInstall(false)} />}
    </div>
  );
};

export default FleetInventory;
