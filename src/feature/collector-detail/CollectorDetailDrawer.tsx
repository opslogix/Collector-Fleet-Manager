import { css, keyframes } from '@emotion/css';
import React, { useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2, IconName } from '@grafana/data';
import {
  Alert,
  Badge,
  Drawer,
  Icon,
  LoadingPlaceholder,
  Stack,
  Tab,
  TabsBar,
  useStyles2,
  useTheme2,
} from '@grafana/ui';

import { errorMessage } from '../../api/queryClient';
import { CollectorStatus } from '../collector-list/components/CollectorStatus';
import {
  ATTRIBUTE_ACTION_PARAM,
  COLLECTOR_HEALTH_PARAM,
  COLLECTOR_ID_PARAM,
  COLLECTOR_TAB_PARAM,
} from '../collector-list/constants';
import { invalidateCollectors } from '../collector-list/hooks/listPolling';
import { getCollectorDisplay, toDate } from '../collector-list/utils/collector';
import { CollectorDetailContext, CollectorDetailContextValue } from './CollectorDetailContext';
import { useCollectorDetailData } from './hooks/useCollectorDetailData';
import { AlertsTab } from './tabs/AlertsTab';
import { AttributesTab } from './tabs/AttributesTab';
import { ConfigurationTab } from './tabs/ConfigurationTab';
import { HealthTab } from './tabs/HealthTab';
import { LogsTab } from './tabs/LogsTab';
import { getConfigurationTabIcon } from './utils/remoteConfigStatus';

export enum CollectorDetailTab {
  Health = 'health',
  Logs = 'logs',
  Alerts = 'alerts',
  Attributes = 'attributes',
  Configuration = 'configuration',
}

const TABS: Array<{ id: CollectorDetailTab; label: string }> = [
  { id: CollectorDetailTab.Health, label: 'Health' },
  { id: CollectorDetailTab.Logs, label: 'Logs' },
  { id: CollectorDetailTab.Alerts, label: 'Alerts' },
  { id: CollectorDetailTab.Attributes, label: 'Attributes' },
  { id: CollectorDetailTab.Configuration, label: 'Configuration' },
];

function tabFromParam(value: string | null): CollectorDetailTab {
  return TABS.find((t) => t.id === value)?.id ?? CollectorDetailTab.Health;
}

/** Collector detail, shown as a drawer over the inventory (`?collector_id=<id>&collector_tab=<tab>`). */
export function CollectorDetailDrawer({ collectorId }: { collectorId: string }) {
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get(COLLECTOR_TAB_PARAM);
  const activeTab = tabFromParam(tabParam);
  const data = useCollectorDetailData(collectorId);
  const { collector, state } = data;

  const setTab = (tab: CollectorDetailTab) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set(COLLECTOR_TAB_PARAM, tab);
      next.delete(ATTRIBUTE_ACTION_PARAM);
      return next;
    });

  // Open on the Configuration tab when the collector reports a configuration error.
  const initialTabChecked = useRef(false);
  useEffect(() => {
    if (initialTabChecked.current || state === undefined) {
      return;
    }
    initialTabChecked.current = true;
    if (data.configurationError && !tabParam) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set(COLLECTOR_TAB_PARAM, CollectorDetailTab.Configuration);
          return next;
        },
        { replace: true }
      );
    }
  }, [state, data.configurationError, tabParam, setParams]);

  const onClose = () => {
    // The list may show a stale status/attributes for this collector; refresh it.
    invalidateCollectors();
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      [COLLECTOR_ID_PARAM, COLLECTOR_TAB_PARAM, ATTRIBUTE_ACTION_PARAM, COLLECTOR_HEALTH_PARAM].forEach((p) =>
        next.delete(p)
      );
      return next;
    });
  };

  const configIcon = getConfigurationTabIcon({
    status: data.status,
    configurationError: data.configurationError,
    serverConfig: data.serverConfig,
    effectiveConfig: data.effectiveConfig,
    isRolloutStale: data.isRolloutStale,
    serverConfigError: data.serverConfigError,
  });
  const configIconColor =
    configIcon === 'exclamation-circle'
      ? theme.colors.error.text
      : configIcon === 'exclamation-triangle'
        ? theme.colors.warning.text
        : undefined;
  const ConfigSuffix = useMemo(
    () => (configIcon ? makeIconSuffix(configIcon, configIconColor) : undefined),
    [configIcon, configIconColor]
  );

  const display = collector ? getCollectorDisplay(collector) : undefined;
  const contextValue: CollectorDetailContextValue | null = collector ? { ...data, collector, collectorId } : null;

  return (
    <Drawer
      title={display?.primary ?? collectorId}
      size="md"
      onClose={onClose}
      subtitle={
        <div className={styles.subtitle}>
          <Stack direction="column" gap={1} alignItems="flex-start">
            {display?.hasDistinctName && <span className={styles.secondaryId}>{display.secondary}</span>}
            <Stack direction="row" gap={2} alignItems="center">
              <Badge text={data.isOtel ? 'OpenTelemetry' : 'Alloy'} color="darkgrey" />
              <span className={styles.separator}>|</span>
              <CollectorStatus
                showLabel
                healthStatus={state?.health}
                remoteConfigStatus={data.status}
                markedInactive={!!toDate(collector?.markedInactiveAt)}
                isApplying={data.isRolloutPending}
                isRolloutStale={data.isRolloutStale}
              />
            </Stack>
          </Stack>
        </div>
      }
      tabs={
        <TabsBar>
          {TABS.map((tab) => (
            <Tab
              key={tab.id}
              label={tab.label}
              active={activeTab === tab.id}
              onChangeTab={() => setTab(tab.id)}
              suffix={tab.id === CollectorDetailTab.Configuration ? ConfigSuffix : undefined}
              data-testid={`collector-detail-tab-${tab.id}`}
            />
          ))}
        </TabsBar>
      }
    >
      <div data-testid="collector-detail-drawer-content">
        {data.collectorError && (
          <Alert severity="error" title="Could not load this collector">
            {errorMessage(data.collectorError)}
          </Alert>
        )}
        {data.stateError && (
          <Alert severity="error" title="Could not load the collector state">
            {errorMessage(data.stateError)}
          </Alert>
        )}
        {data.isCollectorPending && <LoadingPlaceholder text="Loading..." />}
        {contextValue && (
          <CollectorDetailContext.Provider value={contextValue}>
            {activeTab === CollectorDetailTab.Health && <HealthTab />}
            {activeTab === CollectorDetailTab.Logs && <LogsTab />}
            {activeTab === CollectorDetailTab.Alerts && <AlertsTab />}
            {activeTab === CollectorDetailTab.Attributes && <AttributesTab />}
            {activeTab === CollectorDetailTab.Configuration && <ConfigurationTab />}
          </CollectorDetailContext.Provider>
        )}
      </div>
    </Drawer>
  );
}

const spin = keyframes({ from: { transform: 'rotate(0deg)' }, to: { transform: 'rotate(360deg)' } });
const spinClass = css({ animation: `${spin} 1s linear infinite` });

function makeIconSuffix(name: IconName, color: string | undefined) {
  function ConfigTabSuffix({ className }: { className?: string }) {
    return (
      <Icon
        name={name}
        className={name === 'spinner' ? `${className ?? ''} ${spinClass}` : className}
        style={color ? { color } : undefined}
        aria-label={name === 'spinner' ? 'Rolling out configuration' : 'Configuration has a problem'}
      />
    );
  }
  return ConfigTabSuffix;
}

const getStyles = (theme: GrafanaTheme2) => ({
  subtitle: css({ marginTop: theme.spacing(1) }),
  separator: css({ color: theme.colors.text.secondary, userSelect: 'none' }),
  secondaryId: css({
    color: theme.colors.text.secondary,
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
