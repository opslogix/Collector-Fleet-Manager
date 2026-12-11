import { useQuery } from '@tanstack/react-query';
import { lastValueFrom } from 'rxjs';

import { getBackendSrv } from '@grafana/runtime';

import { collectorClient } from '../../../api/transport';
import { buildDiscoveredHosts, CollectorIdentity, DiscoveredHost } from '../utils/hosts';
import {
  collectorHostMap,
  discoveryQueries,
  DsFrame,
  mergeTargetSamples,
  parseFrames,
  WindowValue,
} from '../utils/queries';

const REFRESH_MS = 60_000;
const COLLECTOR_PAGE_SIZE = 100;
/** Safety stop for very large fleets (50 x 100 collectors). */
const MAX_COLLECTOR_PAGES = 50;

interface DsQueryResponse {
  results?: Record<string, { error?: string; frames?: DsFrame[] }>;
}

async function queryMetrics(datasourceUid: string, windowValue: WindowValue) {
  const q = discoveryQueries(windowValue);
  const instant = (refId: string, expr: string) => ({
    refId,
    datasource: { type: 'prometheus', uid: datasourceUid },
    expr,
    instant: true,
    range: false,
  });
  const response = await lastValueFrom(
    getBackendSrv().fetch<DsQueryResponse>({
      url: '/api/ds/query',
      method: 'POST',
      showErrorAlert: false,
      data: {
        from: `now-${windowValue}`,
        to: 'now',
        queries: [instant('current', q.current), instant('lastSeen', q.lastSeen), instant('hosts', q.collectorHosts)],
      },
    })
  );
  const results = response.data.results ?? {};
  const error = results.current?.error ?? results.lastSeen?.error;
  if (error) {
    throw new Error(error);
  }
  return {
    samples: mergeTargetSamples(parseFrames(results.lastSeen?.frames), parseFrames(results.current?.frames)),
    // The self-monitoring lookup is a hint only; ignore its errors.
    collectorHosts: collectorHostMap(parseFrames(results.hosts?.frames)),
  };
}

export async function listAllCollectors(signal: AbortSignal): Promise<CollectorIdentity[]> {
  const out: CollectorIdentity[] = [];
  let pageToken = '';
  for (let page = 0; page < MAX_COLLECTOR_PAGES; page++) {
    const res = await collectorClient.listCollectors({ pageSize: COLLECTOR_PAGE_SIZE, pageToken }, { signal });
    for (const c of res.collectors) {
      out.push({ id: c.id, name: c.name, attributes: { ...c.localAttributes, ...c.remoteAttributes } });
    }
    pageToken = res.nextPageToken;
    if (!pageToken) {
      break;
    }
  }
  return out;
}

export interface DiscoveredHostsResult {
  hosts: DiscoveredHost[];
  collectorCount: number;
}

/** Hosts behind the scrape targets in the metrics data source, matched against the Inventory. */
export function useDiscoveredHosts(datasourceUid: string | undefined, windowValue: WindowValue) {
  return useQuery<DiscoveredHostsResult>({
    queryKey: ['discoveredHosts', datasourceUid, windowValue],
    queryFn: async ({ signal }) => {
      const [metrics, collectors] = await Promise.all([
        queryMetrics(datasourceUid!, windowValue),
        listAllCollectors(signal),
      ]);
      const identities = collectors.map((c) => ({ ...c, selfInstances: metrics.collectorHosts.get(c.id) ?? [] }));
      return { hosts: buildDiscoveredHosts(metrics.samples, identities), collectorCount: collectors.length };
    },
    enabled: !!datasourceUid,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
}
