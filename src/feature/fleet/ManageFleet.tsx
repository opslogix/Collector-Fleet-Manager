import { css } from '@emotion/css';
import React from 'react';
import { useLocation } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { PluginPage } from '@grafana/runtime';
import { useStyles2 } from '@grafana/ui';

import { FLEET_MANAGEMENT_PATH, PLUGIN_BASE_URL } from '../../constants';
import { fleetManagementIconSvg } from '../common/components/FleetIcon';
import { getFleetTabs } from '../common/components/Tabs/Tabs';
import { TabsPanel } from '../common/components/Tabs/TabsPanel';

const ManageFleet = () => {
  const styles = useStyles2(getStyles);
  const { pathname } = useLocation();
  const activeTab = pathname.split('/').filter(Boolean).pop() ?? '';

  return (
    <PluginPage
      subTitle={
        <span className={styles.subTitle}>
          Keep track of every collector and push configuration to them from one place
        </span>
      }
      pageNav={{
        text: 'Fleet Management',
        img: fleetManagementIconSvg,
        hideFromBreadcrumbs: true,
        url: `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}`,
      }}
    >
      <div data-testid="fleet-management-page">
        <TabsPanel tabs={getFleetTabs()} activeTab={activeTab} />
      </div>
    </PluginPage>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  subTitle: css({
    marginLeft: theme.spacing(6),
  }),
});

export default ManageFleet;
