import { QueryClientProvider } from '@tanstack/react-query';
import React, { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';

import { AppRootProps } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { LoadingPlaceholder } from '@grafana/ui';

import { queryClient } from '../../api/queryClient';
import {
  DISCOVERED_HOSTS_PATH,
  FLEET_MANAGEMENT_PATH,
  NETWORK_DEVICES_PATH,
  PLUGIN_BASE_URL,
  RC_CREATE_CONFIGURATION_PATH,
  RC_PIPELINE_HISTORY_DETAIL_PATH,
  RC_UPDATE_CONFIGURATION_PATH,
} from '../../constants';
import { getFleetTabs } from '../common/components/Tabs/Tabs';
import { AppJSONData } from '../common/types';
import { EnsureHealthPipelines } from '../fleet-overview/EnsureHealthPipelines';
import { AppContext } from './AppContext';

const ManageFleet = lazy(() => import('../fleet/ManageFleet'));
const CreateConfiguration = lazy(() => import('../remote-configuration/pages/CreateConfiguration'));
const UpdateConfiguration = lazy(() => import('../remote-configuration/pages/UpdateConfiguration'));
const DiscoveredHostsPage = lazy(() => import('../discovered-hosts/DiscoveredHostsPage'));
const NetworkDevicesPage = lazy(() => import('../network-devices/NetworkDevicesPage'));
const PipelineHistoryDetail = lazy(() => import('../remote-configuration/pages/PipelineHistoryDetail'));

/** Grafana's router basename is not the plugin prefix, so redirect with the absolute path. */
function RedirectToPluginRoute({ route }: { route: string }) {
  useEffect(() => {
    locationService.replace(`${PLUGIN_BASE_URL}/${route}`);
  }, [route]);
  return null;
}

function App(props: AppRootProps<AppJSONData>) {
  const jsonData = props.meta.jsonData ?? {};
  const fm = `/${FLEET_MANAGEMENT_PATH}`;

  return (
    <AppContext.Provider value={{ jsonData }}>
      <QueryClientProvider client={queryClient}>
        <EnsureHealthPipelines />
        <Suspense fallback={<LoadingPlaceholder text="Loading..." />}>
          <Routes>
            <Route path="/" element={<RedirectToPluginRoute route={`${FLEET_MANAGEMENT_PATH}/fleet-inventory`} />} />
            <Route path={fm} element={<RedirectToPluginRoute route={`${FLEET_MANAGEMENT_PATH}/fleet-inventory`} />} />
            {getFleetTabs().map((tab) => (
              <Route key={tab.id} path={`${fm}/${tab.id}`} element={<ManageFleet />} />
            ))}
            <Route path={`${fm}/${RC_CREATE_CONFIGURATION_PATH}`} element={<CreateConfiguration />} />
            <Route path={`${fm}/${RC_UPDATE_CONFIGURATION_PATH}/:id`} element={<UpdateConfiguration />} />
            <Route path={`${fm}/${RC_PIPELINE_HISTORY_DETAIL_PATH}`} element={<PipelineHistoryDetail />} />
            <Route path={`/${DISCOVERED_HOSTS_PATH}`} element={<DiscoveredHostsPage />} />
            <Route path={`/${NETWORK_DEVICES_PATH}/*`} element={<NetworkDevicesPage />} />
            <Route path="*" element={<RedirectToPluginRoute route={`${FLEET_MANAGEMENT_PATH}/fleet-inventory`} />} />
          </Routes>
        </Suspense>
      </QueryClientProvider>
    </AppContext.Provider>
  );
}

export default App;
