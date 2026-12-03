import { css } from '@emotion/css';
import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Combobox, Stack, useStyles2 } from '@grafana/ui';

import { useAppContext } from '../../app/AppContext';
import { COLLECTOR_HEALTH_PARAM } from '../../collector-list/constants';
import { useCollectorDetail } from '../CollectorDetailContext';
import { DatasourceNotConfigured } from '../components/DatasourceNotConfigured';
import { HealthProbeStatus, useHealthProbe } from '../hooks/useHealthProbe';
import {
  clusterNodeScene,
  collectorHealthScene,
  prometheusComponentsScene,
  remoteConfigScene,
  resourcesScene,
} from '../scenes/healthScenes';

export enum HealthSubTab {
  Collector = 'collector',
  Resources = 'resources',
  RemoteConfig = 'remote-config',
  PrometheusComponents = 'prometheus-components',
  ClusterNode = 'cluster-node',
}

const SUB_TABS = [
  { value: HealthSubTab.Collector, label: 'Collector' },
  { value: HealthSubTab.Resources, label: 'Resources' },
  { value: HealthSubTab.RemoteConfig, label: 'Remote Configuration' },
  { value: HealthSubTab.PrometheusComponents, label: 'Prometheus Components' },
  { value: HealthSubTab.ClusterNode, label: 'Cluster Node' },
];

export function HealthTab() {
  const styles = useStyles2(getStyles);
  const { jsonData } = useAppContext();
  const { collectorId, isOtel } = useCollectorDetail();
  const [params, setParams] = useSearchParams();
  const datasourceUid = jsonData.metricsDatasourceUid;
  const logsDatasourceUid = jsonData.logsDatasourceUid;
  const subTab = SUB_TABS.find((t) => t.value === params.get(COLLECTOR_HEALTH_PARAM))?.value ?? HealthSubTab.Collector;
  const probe = useHealthProbe(isOtel ? undefined : datasourceUid, collectorId);

  const scene = useMemo(() => {
    if (!datasourceUid) {
      return null;
    }
    switch (subTab) {
      case HealthSubTab.Resources:
        return resourcesScene(datasourceUid, collectorId);
      case HealthSubTab.RemoteConfig:
        return remoteConfigScene(datasourceUid, collectorId, logsDatasourceUid);
      case HealthSubTab.PrometheusComponents:
        return prometheusComponentsScene(datasourceUid, collectorId);
      case HealthSubTab.ClusterNode:
        return clusterNodeScene(datasourceUid, collectorId);
      default:
        return collectorHealthScene(datasourceUid, collectorId);
    }
  }, [datasourceUid, logsDatasourceUid, collectorId, subTab]);

  return (
    <div>
      <div className={styles.header}>
        <h3 className={styles.title}>Collector health</h3>
      </div>

      {!datasourceUid ? (
        <DatasourceNotConfigured kind="metrics" />
      ) : (
        <>
          {probe.data === HealthProbeStatus.NoData && (
            <Alert title="Waiting for data" severity="info">
              Nothing has arrived for <code>collector_id=&quot;{collectorId}&quot;</code> in the past 15 minutes.{' '}
              Self-monitoring metrics can take a little while to show up after a collector starts or after its metrics
              and logs pipelines are set up.
            </Alert>
          )}
          {probe.data === HealthProbeStatus.Error && (
            <Alert title="Health data unavailable" severity="error">
              Querying the metrics data source failed.
            </Alert>
          )}
          <Stack direction="row" alignItems="center" gap={1}>
            <label className={styles.label} htmlFor="collector-health-dashboard">
              Health dashboard
            </label>
            <Combobox<HealthSubTab>
              id="collector-health-dashboard"
              options={SUB_TABS}
              value={subTab}
              width="auto"
              minWidth={24}
              onChange={(option) =>
                setParams((prev) => {
                  const next = new URLSearchParams(prev);
                  next.set(COLLECTOR_HEALTH_PARAM, option.value);
                  return next;
                })
              }
            />
          </Stack>
          {scene && (
            <div className={styles.scene} data-testid={`collector-health-${subTab}`}>
              <scene.Component model={scene} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  header: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing(1),
  }),
  title: css({ margin: 0 }),
  label: css({ fontSize: theme.typography.bodySmall.fontSize, whiteSpace: 'nowrap' }),
  scene: css({ marginTop: theme.spacing(1) }),
});
