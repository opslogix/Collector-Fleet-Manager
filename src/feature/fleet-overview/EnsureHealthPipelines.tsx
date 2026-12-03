import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { fetchServerInfo } from '../../api/info';
import { queryKeys } from '../../api/keys';
import { queryClient } from '../../api/queryClient';
import { pipelineClient } from '../../api/transport';
import { PipelineSource_SourceType } from '../../gen/pipeline/v2/pipeline_pb';
import { canBootstrapHealthPipelines } from '../common/utils/permissions';

export const SELF_MONITORING_PIPELINE_NAME_PREFIX = 'self_monitoring_';
export const BOOTSTRAP_NAMESPACE = 'fleet-management-init';

/** True when at least one generated self-monitoring pipeline exists. */
async function hasSelfMonitoringPipelines(): Promise<boolean> {
  const res = await pipelineClient.listPipelines({
    pageSize: 1000,
    filter: { name: SELF_MONITORING_PIPELINE_NAME_PREFIX },
  });
  return res.pipelines.some(
    (p) =>
      p.name.startsWith(SELF_MONITORING_PIPELINE_NAME_PREFIX) &&
      (!p.source || (p.source.type === PipelineSource_SourceType.GRAFANA && p.source.namespace === BOOTSTRAP_NAMESPACE))
  );
}

/**
 * Bootstraps the self-monitoring pipelines when none exist, so every collector reports the metrics
 * and logs that power the health views. Deleting all of them brings back the latest defaults.
 */
export const EnsureHealthPipelines = () => {
  const enabled = canBootstrapHealthPipelines();
  const attempted = useRef(false);
  const info = useQuery({ queryKey: queryKeys.info, queryFn: fetchServerInfo, enabled, staleTime: 60_000 });
  const exists = useQuery({
    queryKey: [...queryKeys.pipelines, 'bootstrap-exists'],
    queryFn: hasSelfMonitoringPipelines,
    enabled: enabled && !!info.data?.selfMonitoringReady,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!enabled || attempted.current || exists.data !== false) {
      return;
    }
    attempted.current = true;
    pipelineClient
      .createAlloyPipelines({})
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.pipelines }))
      .catch((e) => console.warn('[CollectorFleetManager] could not create self-monitoring pipelines', e));
  }, [enabled, exists.data]);

  return null;
};
