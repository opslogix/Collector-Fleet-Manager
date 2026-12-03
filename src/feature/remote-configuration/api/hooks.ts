import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { timestampFromDate } from '@bufbuild/protobuf/wkt';

import { queryKeys } from '../../../api/keys';
import { queryClient } from '../../../api/queryClient';
import { collectorClient, fleetClient, pipelineClient } from '../../../api/transport';
import { ListCollectorsRequest_SortBy } from '../../../gen/collector/v2/collector_pb';
import { HistoryEntry } from '../../../gen/collectorfleetmanager/v1/fleet_pb';
import { ListPipelinesRequest_SortBy } from '../../../gen/pipeline/v2/pipeline_pb';

export const PIPELINE_PAGE_SIZE = 100;
const COLLECTOR_PAGE_SIZE = 50;
const REVISION_PAGE_SIZE = 1000;
/** Upper bound of revisions loaded for the "all pipelines" history view. */
const MAX_HISTORY_REVISIONS = 5000;

/** Invalidates every pipeline and revision query after a write. */
export async function invalidatePipelineQueries(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.pipelines }),
    queryClient.invalidateQueries({ queryKey: queryKeys.revisions }),
    // Matching collectors' effective configuration changes with the pipelines.
    queryClient.invalidateQueries({ queryKey: queryKeys.collectors }),
  ]);
}

export interface PipelineListParams {
  name: string;
  enabled?: boolean;
  sortBy: ListPipelinesRequest_SortBy;
  sortDescending: boolean;
}

/** Paginated pipeline list (server-side filter and sort). */
export function usePipelinesInfinite(params: PipelineListParams) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.pipelineList({ ...params, kind: 'infinite' }),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      pipelineClient.listPipelines(
        {
          pageSize: PIPELINE_PAGE_SIZE,
          pageToken: pageParam,
          sortBy: params.sortBy,
          sortDescending: params.sortDescending,
          filter: { name: params.name || undefined, enabled: params.enabled },
        },
        { signal }
      ),
    getNextPageParam: (last) => last.nextPageToken || undefined,
    placeholderData: keepPreviousData,
  });
  const pipelines = query.data?.pages.flatMap((p) => p.pipelines) ?? [];
  return { ...query, pipelines };
}

export function usePipeline(id: string | undefined, options: { refetchOnMount?: boolean | 'always' } = {}) {
  return useQuery({
    queryKey: queryKeys.pipeline(id ?? ''),
    queryFn: ({ signal }) => pipelineClient.getPipeline({ id: id! }, { signal }),
    enabled: !!id,
    refetchOnMount: options.refetchOnMount,
  });
}

/** Resolves a pipeline by name (drawer deep links). */
export function usePipelineByName(name: string | undefined, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.pipelines, 'by-name', name ?? ''],
    queryFn: async ({ signal }) => {
      const { id } = await pipelineClient.getPipelineID({ name: name! }, { signal });
      return pipelineClient.getPipeline({ id }, { signal });
    },
    enabled: enabled && !!name,
    retry: false,
  });
}

/** All revisions of one pipeline, newest first. */
export function usePipelineRevisions(pipelineId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.revisionList({ pipelineId }),
    queryFn: async ({ signal }) => {
      const out: HistoryEntry[] = [];
      let pageToken = '';
      do {
        const res = await fleetClient.listHistory(
          { pipelineId: pipelineId!, pageSize: REVISION_PAGE_SIZE, pageToken },
          { signal }
        );
        out.push(...res.revisions);
        pageToken = res.nextPageToken;
      } while (pageToken);
      return out;
    },
    enabled: !!pipelineId,
  });
}

/** Revisions of all pipelines in a time range, newest first. */
export function useAllRevisions({ from, to, enabled = true }: { from: Date; to: Date; enabled?: boolean }) {
  const range = { from: from.toISOString(), to: to.toISOString() };
  return useQuery({
    queryKey: queryKeys.revisionList({ all: true, ...range }),
    queryFn: async ({ signal }) => {
      const out: HistoryEntry[] = [];
      let pageToken = '';
      let truncated = false;
      do {
        const res = await fleetClient.listHistory(
          {
            pageSize: REVISION_PAGE_SIZE,
            pageToken,
            since: timestampFromDate(from),
            until: timestampFromDate(to),
          },
          { signal }
        );
        out.push(...res.revisions);
        pageToken = res.nextPageToken;
        if (out.length >= MAX_HISTORY_REVISIONS && pageToken) {
          truncated = true;
          break;
        }
      } while (pageToken);
      return { revisions: out, truncated };
    },
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useRevision(revisionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.revision(revisionId ?? ''),
    queryFn: ({ signal }) => fleetClient.getHistoryEntry({ revisionId: revisionId! }, { signal }),
    enabled: enabled && !!revisionId,
  });
}

export function useCollectorAttributes() {
  return useQuery({
    queryKey: queryKeys.collectorAttributes,
    queryFn: ({ signal }) => collectorClient.listCollectorAttributes({}, { signal }),
    staleTime: 60_000,
  });
}

/** Collectors matching a matcher set (all matchers must match), with live state. */
export function useMatchedCollectors({
  matchers,
  search,
  enabled = true,
}: {
  matchers: string[];
  search?: string;
  enabled?: boolean;
}) {
  const filter = { matchers, id: search || undefined, statuses: [], activityStates: [] };
  const list = useInfiniteQuery({
    queryKey: queryKeys.collectorList({ matchers, search, kind: 'rc-matched' }),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      collectorClient.listCollectors(
        {
          pageSize: COLLECTOR_PAGE_SIZE,
          pageToken: pageParam,
          sortBy: ListCollectorsRequest_SortBy.ID,
          includeState: true,
          filter,
        },
        { signal }
      ),
    getNextPageParam: (last) => last.nextPageToken || undefined,
    enabled,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const count = useQuery({
    queryKey: queryKeys.collectorCount({ matchers, search, kind: 'rc-matched' }),
    queryFn: ({ signal }) => collectorClient.countCollectors({ filter }, { signal }),
    enabled,
    placeholderData: keepPreviousData,
  });
  const collectors = list.data?.pages.flatMap((p) => p.collectors) ?? [];
  return { ...list, collectors, totalCount: count.data?.count, isCountLoading: count.isLoading };
}
