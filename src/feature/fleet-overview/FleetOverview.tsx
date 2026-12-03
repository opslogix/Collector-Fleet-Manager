import { css } from '@emotion/css';
import { useQuery } from '@tanstack/react-query';
import React, { useMemo } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, LoadingPlaceholder, useStyles2 } from '@grafana/ui';

import { queryKeys } from '../../api/keys';
import { errorMessage } from '../../api/queryClient';
import { fleetClient } from '../../api/transport';
import { toOverviewData } from './overviewData';
import { createFleetOverviewScene } from './overviewScene';

const FleetOverview = () => {
  const styles = useStyles2(getStyles);
  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.summary,
    queryFn: () => fleetClient.getFleetSummary({}),
    refetchInterval: 60_000,
  });
  const scene = useMemo(() => (data ? createFleetOverviewScene(toOverviewData(data)) : null), [data]);

  if (isLoading) {
    return (
      <div className={styles.centered}>
        <LoadingPlaceholder text="Fetching fleet health..." />
      </div>
    );
  }
  if (error) {
    return (
      <Alert title="Fleet health could not be loaded" severity="error">
        {errorMessage(error)}
      </Alert>
    );
  }
  if (!scene) {
    return (
      <Alert title="Nothing to show yet" severity="info">
        There is no fleet health data to display right now.
      </Alert>
    );
  }
  return (
    <div className={styles.scene} data-testid="fleet-overview">
      <scene.Component model={scene} />
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  scene: css({
    // Our stat panels render their own title, so suppress Grafana's hover header.
    '[class*="hover-container-widget"]': { display: 'none !important' },
  }),
  centered: css({ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '50vh' }),
});

export default FleetOverview;
