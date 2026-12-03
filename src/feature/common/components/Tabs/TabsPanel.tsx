import { css } from '@emotion/css';
import React, { Suspense } from 'react';
import { useNavigate } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { LoadingPlaceholder, Tab, TabContent, TabsBar, useStyles2 } from '@grafana/ui';

import { FLEET_MANAGEMENT_PATH, PLUGIN_BASE_URL } from '../../../../constants';
import { FleetTab, FleetTabs } from './Tabs';

interface Props {
  tabs: FleetTab[];
  activeTab: string;
}

/** The tab that should be highlighted for a route id (history lives under Remote configuration). */
function highlightedTab(activeTab: string): string {
  return activeTab === FleetTabs.PipelinesHistory ? FleetTabs.RemoteConfiguration : activeTab;
}

export const TabsPanel = ({ tabs, activeTab }: Props) => {
  const styles = useStyles2(getStyles);
  const navigate = useNavigate();
  const current = tabs.find((t) => t.id === activeTab) ?? tabs.find((t) => t.isDefault) ?? tabs[0];
  const highlighted = highlightedTab(current.id);

  return (
    <>
      <TabsBar>
        {tabs
          .filter((tab) => tab.isVisible)
          .map((tab) => (
            <Tab
              key={tab.id}
              label={tab.label}
              active={highlighted === tab.id}
              onChangeTab={() => navigate(`${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/${tab.id}`)}
              data-testid={`fleet-tab-${tab.id}`}
            />
          ))}
      </TabsBar>
      <TabContent className={styles.tabContainer}>
        <Suspense fallback={<LoadingPlaceholder text="Loading..." />}>{current.component}</Suspense>
      </TabContent>
    </>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  tabContainer: css({
    marginTop: theme.spacing(5),
    marginBottom: theme.spacing(5),
  }),
});
