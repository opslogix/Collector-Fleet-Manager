import { css } from '@emotion/css';
import React, { useMemo } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { config } from '@grafana/runtime';
import { TextLink, useStyles2 } from '@grafana/ui';

import { useAppContext } from '../../app/AppContext';
import { useCollectorDetail } from '../CollectorDetailContext';
import { collectorAlertsScene } from '../scenes/logsAndAlertsScenes';

export function AlertsTab() {
  const styles = useStyles2(getStyles);
  const { jsonData } = useAppContext();
  const { collectorId } = useCollectorDetail();
  const scene = useMemo(
    () => collectorAlertsScene(collectorId, jsonData.metricsDatasourceUid),
    [collectorId, jsonData.metricsDatasourceUid]
  );

  return (
    <div className={styles.panel}>
      <h3>Alerts</h3>
      <p className={styles.description}>
        Listed here are alert instances from this Grafana that are labelled{' '}
        <code>collector_id=&quot;{collectorId}&quot;</code>. No rules ship with the plugin: write your own in{' '}
        <TextLink href={`${config.appSubUrl ?? ''}/alerting/list`}>Alerting</TextLink> against the self-monitoring
        metrics, and preserve the <code>collector_id</code> label so they show up on this tab.
        {!jsonData.metricsDatasourceUid && (
          <> Alerts managed by a data source appear too once a metrics data source is set in the plugin settings.</>
        )}
      </p>
      <scene.Component model={scene} />
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  panel: css({ overflow: 'auto', '*': { wordBreak: 'break-word' }, flex: 1 }),
  description: css({ marginBottom: theme.spacing(2), color: theme.colors.text.secondary }),
});
