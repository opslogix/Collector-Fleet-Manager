import { css } from '@emotion/css';
import React, { lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { PluginPage } from '@grafana/runtime';
import { LoadingPlaceholder, Tab, TabContent, TabsBar, useStyles2 } from '@grafana/ui';

import { NETWORK_DEVICES_URL } from '../../constants';

const DevicesView = lazy(() => import('./components/DevicesView'));
const NeighborsView = lazy(() => import('./components/NeighborsView'));
const DiscoveriesView = lazy(() => import('./components/DiscoveriesView'));

export const NETWORK_TABS = [
  { id: 'devices', label: 'Devices', component: <DevicesView /> },
  { id: 'neighbors', label: 'Neighbors', component: <NeighborsView /> },
  { id: 'discoveries', label: 'Discoveries', component: <DiscoveriesView /> },
] as const;

export type NetworkTabId = (typeof NETWORK_TABS)[number]['id'];

const NetworkDevicesPage = () => {
  const styles = useStyles2(getStyles);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const last = pathname.split('/').filter(Boolean).pop() ?? '';
  const current = NETWORK_TABS.find((t) => t.id === last) ?? NETWORK_TABS[0];

  return (
    <PluginPage
      pageNav={{ text: 'Network devices', url: NETWORK_DEVICES_URL, hideFromBreadcrumbs: true }}
      subTitle="Switches, routers, firewalls and other SNMP devices your collectors discover"
    >
      <TabsBar>
        {NETWORK_TABS.map((t) => (
          <Tab
            key={t.id}
            label={t.label}
            active={t.id === current.id}
            onChangeTab={() => navigate(`${NETWORK_DEVICES_URL}/${t.id}`)}
            data-testid={`network-tab-${t.id}`}
          />
        ))}
      </TabsBar>
      <TabContent className={styles.content}>
        <Suspense fallback={<LoadingPlaceholder text="Loading..." />}>{current.component}</Suspense>
      </TabContent>
    </PluginPage>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  content: css({
    marginTop: theme.spacing(3),
    marginBottom: theme.spacing(5),
  }),
});

export default NetworkDevicesPage;
