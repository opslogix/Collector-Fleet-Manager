import { useQuery } from '@tanstack/react-query';
import { lastValueFrom } from 'rxjs';

import { getBackendSrv } from '@grafana/runtime';

import { alloyMetricsSelector } from '../scenes/common';

export enum HealthProbeStatus {
  Success = 'success',
  NoData = 'noData',
  Error = 'error',
}

interface DsQueryResponse {
  results?: Record<string, { error?: string; frames?: Array<{ data?: { values?: unknown[][] } }> }>;
}

/** Does the metrics data source have any self-monitoring series for this collector (last 15 minutes)? */
async function probe(datasourceUid: string, collectorId: string): Promise<HealthProbeStatus> {
  const response = await lastValueFrom(
    getBackendSrv().fetch<DsQueryResponse>({
      url: '/api/ds/query',
      method: 'POST',
      showErrorAlert: false,
      data: {
        from: 'now-15m',
        to: 'now',
        queries: [
          {
            refId: 'A',
            datasource: { type: 'prometheus', uid: datasourceUid },
            expr: `count(alloy_build_info{${alloyMetricsSelector(collectorId)}})`,
            instant: true,
            range: false,
          },
        ],
      },
    })
  );
  const result = response.data.results?.A;
  if (result?.error) {
    return HealthProbeStatus.Error;
  }
  const hasValues = (result?.frames ?? []).some((f) => (f.data?.values ?? []).some((col) => col.length > 0));
  return hasValues ? HealthProbeStatus.Success : HealthProbeStatus.NoData;
}

/** Polls every 5s until data shows up, like the cloud's "Data is loading" banner. */
export function useHealthProbe(datasourceUid: string | undefined, collectorId: string) {
  return useQuery({
    queryKey: ['collectors', 'healthProbe', datasourceUid, collectorId],
    queryFn: () => probe(datasourceUid!, collectorId).catch(() => HealthProbeStatus.Error),
    enabled: !!datasourceUid,
    refetchInterval: (query) => (query.state.data === HealthProbeStatus.NoData ? 5_000 : false),
    retry: false,
  });
}
