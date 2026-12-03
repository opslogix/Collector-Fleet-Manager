import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { queryKeys } from '../../../api/keys';
import { collectorClient } from '../../../api/transport';
import { Collector, CollectorType } from '../../../gen/collector/v2/collector_pb';
import { PAGE_SIZE } from '../constants';
import { InventoryFilters, SortState } from '../types';
import { buildListFilter, hasAnyFilter, sortToRequest } from '../utils/filters';
import { useCollectorListPollInterval } from './listPolling';

export function useCollectorList(filters: InventoryFilters, sort: SortState, { enablePolling = true } = {}) {
  const pollInterval = useCollectorListPollInterval();
  const listFilter = useMemo(() => buildListFilter(filters), [filters]);
  const sortParams = useMemo(() => sortToRequest(sort), [sort]);
  const filtered = hasAnyFilter(filters);

  const list = useInfiniteQuery({
    queryKey: queryKeys.collectorList({ filter: listFilter, ...sortParams }),
    queryFn: ({ pageParam, signal }) =>
      collectorClient.listCollectors(
        { pageSize: PAGE_SIZE, pageToken: pageParam, includeState: true, filter: listFilter, ...sortParams },
        { signal }
      ),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextPageToken || undefined,
    refetchInterval: enablePolling ? pollInterval : false,
    placeholderData: keepPreviousData,
  });

  const collectors = useMemo<Collector[]>(() => {
    const seen = new Set<string>();
    const out: Collector[] = [];
    for (const page of list.data?.pages ?? []) {
      for (const c of page.collectors) {
        if (!seen.has(c.id)) {
          seen.add(c.id);
          out.push(c);
        }
      }
    }
    return out;
  }, [list.data]);

  // Tenant-wide total (no filter) for the "N collectors" label.
  const total = useQuery({
    queryKey: queryKeys.collectorCount({}),
    queryFn: () => collectorClient.countCollectors({}),
    refetchInterval: enablePolling ? pollInterval : false,
  });

  // Filtered total: turns "100 of many" into "100 of 812" when more pages exist.
  const filteredTotal = useQuery({
    queryKey: queryKeys.collectorCount(listFilter),
    queryFn: () => collectorClient.countCollectors({ filter: listFilter }),
    enabled: filtered,
    refetchInterval: enablePolling ? pollInterval : false,
  });

  return {
    collectors,
    listFilter,
    isLoading: list.isLoading,
    isFetching: list.isFetching,
    isPlaceholderData: list.isPlaceholderData,
    error: list.error,
    fetchNextPage: list.fetchNextPage,
    hasNextPage: !!list.hasNextPage,
    isFetchingNextPage: list.isFetchingNextPage,
    totalCount: total.data?.count,
    filteredTotalCount: filtered ? filteredTotal.data?.count : total.data?.count,
    isFilteredTotalLoading: filtered ? filteredTotal.isLoading : total.isLoading,
  };
}

/** True when the fleet has OTel collectors, so the Type filter is worth showing. */
export function useHasOtelCollectors(): boolean {
  const { data } = useQuery({
    queryKey: queryKeys.collectorCount({ probe: 'otel' }),
    queryFn: () => collectorClient.countCollectors({ filter: { collectorType: CollectorType.OTEL } }),
    staleTime: 5 * 60_000,
  });
  return (data?.count ?? 0) > 0;
}

/** Known attribute names and values, for the filter and attribute editors' autocomplete. */
export function useCollectorAttributes() {
  return useQuery({
    queryKey: queryKeys.collectorAttributes,
    queryFn: () => collectorClient.listCollectorAttributes({}),
    staleTime: 30_000,
  });
}
