import React from 'react';

import { Alert, LinkButton } from '@grafana/ui';

import { CONFIG_PAGE_URL } from '../../../constants';
import { isFleetAdmin } from '../../common/utils/permissions';

interface Props {
  kind: 'metrics' | 'logs';
}

/** Shown on the Health / Logs tabs until the plugin's data sources are configured. */
export function DatasourceNotConfigured({ kind }: Props) {
  const what =
    kind === 'metrics'
      ? 'the Prometheus data source that stores collector self-monitoring metrics'
      : 'the Loki data source that stores collector logs';
  return (
    <Alert severity="info" title={kind === 'metrics' ? 'Metrics data source not set' : 'Logs data source not set'}>
      <p>
        The {kind === 'metrics' ? 'health dashboards' : 'logs'} for this collector need {what}, chosen on the plugin
        configuration page. The plugin looks for series labelled with <code>collector_id</code> and{' '}
        <code>job=&quot;integrations/alloy&quot;</code>.
      </p>
      {isFleetAdmin() ? (
        <LinkButton href={CONFIG_PAGE_URL} variant="secondary" icon="cog" size="sm">
          Go to plugin settings
        </LinkButton>
      ) : (
        <span>An administrator needs to set this up.</span>
      )}
    </Alert>
  );
}
