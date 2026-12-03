import { css } from '@emotion/css';
import React, { useMemo } from 'react';

import { GrafanaTheme2, urlUtil } from '@grafana/data';
import { config } from '@grafana/runtime';
import { LinkButton, useStyles2 } from '@grafana/ui';

import { useAppContext } from '../../app/AppContext';
import { useCollectorDetail } from '../CollectorDetailContext';
import { DatasourceNotConfigured } from '../components/DatasourceNotConfigured';
import { collectorLogsExpr, collectorLogsScene } from '../scenes/logsAndAlertsScenes';

/** Explore URL for the collector's logs in the configured Loki data source. */
export function exploreLogsUrl(datasourceUid: string, collectorId: string): string {
  const panes = {
    logs: {
      datasource: datasourceUid,
      queries: [
        {
          refId: 'A',
          datasource: { type: 'loki', uid: datasourceUid },
          expr: collectorLogsExpr(collectorId, null),
          queryType: 'range',
        },
      ],
      range: { from: 'now-1h', to: 'now' },
    },
  };
  return urlUtil.renderUrl(`${config.appSubUrl ?? ''}/explore`, { schemaVersion: 1, panes: JSON.stringify(panes) });
}

export function LogsTab() {
  const styles = useStyles2(getStyles);
  const { jsonData } = useAppContext();
  const { collectorId } = useCollectorDetail();
  const datasourceUid = jsonData.logsDatasourceUid;
  const scene = useMemo(
    () => (datasourceUid ? collectorLogsScene(datasourceUid, collectorId) : null),
    [datasourceUid, collectorId]
  );

  return (
    <div>
      <div className={styles.header}>
        <h3 className={styles.title}>Collector logs</h3>
        {datasourceUid && (
          <LinkButton
            variant="secondary"
            icon="external-link-alt"
            href={exploreLogsUrl(datasourceUid, collectorId)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Explore Logs
          </LinkButton>
        )}
      </div>
      {scene ? <scene.Component model={scene} /> : <DatasourceNotConfigured kind="logs" />}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  header: css({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: theme.spacing(2),
  }),
  title: css({ margin: 0 }),
});
