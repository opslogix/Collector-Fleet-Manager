import React, { lazy } from 'react';

const FleetOverview = lazy(() => import('../../../fleet-overview/FleetOverview'));
const FleetInventory = lazy(() => import('../../../collector-list/FleetInventory'));
const RemoteConfigurationHome = lazy(() => import('../../../remote-configuration/pages/RemoteConfigurationHome'));
const APIAccess = lazy(() => import('../../../api-access/APIAccess'));

export enum FleetTabs {
  Overview = 'overview',
  FleetInventory = 'fleet-inventory',
  RemoteConfiguration = 'remote-configuration',
  PipelinesHistory = 'pipelines-history',
  APIAccess = 'api-access',
}

export interface FleetTab {
  id: FleetTabs;
  label: string;
  component: React.JSX.Element;
  isVisible: boolean;
  isDefault?: boolean;
}

export const getFleetTabs = (): FleetTab[] => [
  { id: FleetTabs.Overview, label: 'Overview', component: <FleetOverview />, isVisible: true },
  { id: FleetTabs.FleetInventory, label: 'Inventory', component: <FleetInventory />, isVisible: true },
  {
    id: FleetTabs.RemoteConfiguration,
    label: 'Remote configuration',
    component: <RemoteConfigurationHome />,
    isVisible: true,
  },
  // Pipelines history shares the Remote configuration page; it has a route but no tab of its own.
  { id: FleetTabs.PipelinesHistory, label: '', component: <RemoteConfigurationHome />, isVisible: false },
  { id: FleetTabs.APIAccess, label: 'API', component: <APIAccess />, isVisible: true },
];
