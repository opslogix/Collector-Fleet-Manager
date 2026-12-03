import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { COLLECTOR_TYPE_PARAM, MATCHER_PARAM, SEARCH_PARAM, STATUS_PARAM } from '../constants';
import { AttributeFilter, CollectorTypeFilter, InventoryFilters, StatusFilterValue } from '../types';
import { filterToUrlValue, parseCollectorTypeParam, parseStatusParams, urlValuesToFilters } from '../utils/filters';

export interface InventoryFiltersApi {
  filters: InventoryFilters;
  /** Attribute filter rows, including incomplete rows that are not applied yet. */
  attributeRows: AttributeFilter[];
  setSearch: (search: string) => void;
  setStatuses: (statuses: StatusFilterValue[]) => void;
  setCollectorType: (type: CollectorTypeFilter) => void;
  setAttributeRows: (rows: AttributeFilter[]) => void;
  clearSearch: () => void;
  clearFilters: () => void;
}

/**
 * Inventory filters, backed by the URL so links (e.g. from the Overview tab's `?status=`) and reloads
 * restore them: `search`, `status` (repeatable / comma separated), `collector_type`, `matcher` (repeatable).
 */
export function useInventoryFilters(): InventoryFiltersApi {
  const [params, setParams] = useSearchParams();
  const [attributeRows, setRows] = useState<AttributeFilter[]>(() => urlValuesToFilters(params.getAll(MATCHER_PARAM)));

  const search = params.get(SEARCH_PARAM) ?? '';
  const statusKey = params.getAll(STATUS_PARAM).join(',');
  const collectorType = parseCollectorTypeParam(params.get(COLLECTOR_TYPE_PARAM));
  const statuses = useMemo(() => parseStatusParams(statusKey ? [statusKey] : []), [statusKey]);

  // Applied attribute filters: rows with a name. Memoised on their content so editing an
  // unrelated incomplete row does not refetch.
  const appliedKey = JSON.stringify(
    attributeRows.filter((r) => r.name.trim() !== '').map((r) => [r.name, r.operator, r.value])
  );
  const appliedAttributes = useMemo(
    () => attributeRows.filter((r) => r.name.trim() !== ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [appliedKey]
  );

  const filters = useMemo<InventoryFilters>(
    () => ({ search, statuses, collectorType, attributes: appliedAttributes }),
    [search, statuses, collectorType, appliedAttributes]
  );

  const update = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace: true }
      );
    },
    [setParams]
  );

  const setSearch = useCallback(
    (value: string) =>
      update((next) => {
        if (value) {
          next.set(SEARCH_PARAM, value);
        } else {
          next.delete(SEARCH_PARAM);
        }
      }),
    [update]
  );

  const setStatuses = useCallback(
    (values: StatusFilterValue[]) =>
      update((next) => {
        next.delete(STATUS_PARAM);
        if (values.length) {
          next.set(STATUS_PARAM, values.join(','));
        }
      }),
    [update]
  );

  const setCollectorType = useCallback(
    (type: CollectorTypeFilter) =>
      update((next) => {
        if (type) {
          next.set(COLLECTOR_TYPE_PARAM, type);
        } else {
          next.delete(COLLECTOR_TYPE_PARAM);
        }
      }),
    [update]
  );

  const setAttributeRows = useCallback(
    (rows: AttributeFilter[]) => {
      setRows(rows);
      update((next) => {
        next.delete(MATCHER_PARAM);
        rows.filter((r) => r.name.trim() !== '').forEach((r) => next.append(MATCHER_PARAM, filterToUrlValue(r)));
      });
    },
    [update]
  );

  const clearSearch = useCallback(() => setSearch(''), [setSearch]);

  const clearFilters = useCallback(() => {
    setRows([]);
    update((next) => {
      [SEARCH_PARAM, STATUS_PARAM, COLLECTOR_TYPE_PARAM, MATCHER_PARAM].forEach((p) => next.delete(p));
    });
  }, [update]);

  return {
    filters,
    attributeRows,
    setSearch,
    setStatuses,
    setCollectorType,
    setAttributeRows,
    clearSearch,
    clearFilters,
  };
}
