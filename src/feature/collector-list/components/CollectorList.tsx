import { css } from '@emotion/css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, LoadingPlaceholder, Stack, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../api/queryClient';
import { Collector } from '../../../gen/collector/v2/collector_pb';
import { canWriteCollectors } from '../../common/utils/permissions';
import { ATTRIBUTE_ACTION_PARAM, COLLECTOR_HEALTH_PARAM, COLLECTOR_ID_PARAM, COLLECTOR_TAB_PARAM } from '../constants';
import { useCollectorList, useHasOtelCollectors } from '../hooks/useCollectorList';
import { useInventoryFilters } from '../hooks/useInventoryFilters';
import { CollectorSelection, SortState } from '../types';
import { DEFAULT_SORT, hasAnyFilter, hasNonSearchFilters } from '../utils/filters';
import {
  EMPTY_SELECTION,
  headerCheckboxState,
  isSelected,
  pruneSelection,
  selectAllMatching,
  selectedCount,
  selectIds,
  toggleSelected,
} from '../utils/selection';
import { CollectorListBar } from './CollectorListBar';
import { InventoryContext, InventoryContextValue } from './InventoryContext';
import { useHiddenColumns } from './bar/ColumnPicker';
import { BulkTarget } from './modals/bulkTarget';
import { BulkEditAttributesModal } from './modals/BulkEditAttributesModal';
import { DeleteCollectorModal } from './modals/DeleteCollectorModal';
import { DeleteCollectorsModal } from './modals/DeleteCollectorsModal';
import { ACTIONS_COLUMN, DATA_COLUMNS, SELECT_COLUMN } from './table/columns';
import { CollectorTable, TableEmptyState } from './table/CollectorTable';

interface Props {
  onInstallAlloyClick: () => void;
}

export function CollectorList({ onInstallAlloyClick }: Props) {
  const styles = useStyles2(getStyles);
  const canWrite = canWriteCollectors();
  const inventory = useInventoryFilters();
  const { filters } = inventory;
  const [sort, setSort] = useState<SortState>(DEFAULT_SORT);
  const list = useCollectorList(filters, sort);
  const hasOtel = useHasOtelCollectors();
  const [hiddenColumns, setHiddenColumns] = useHiddenColumns();
  const [selection, setSelection] = useState<CollectorSelection>(EMPTY_SELECTION);
  const [bulkModal, setBulkModal] = useState<'edit' | 'delete' | null>(null);
  const [toDelete, setToDelete] = useState<Collector | null>(null);
  const [params, setParams] = useSearchParams();
  const activeCollectorId = params.get(COLLECTOR_ID_PARAM);

  const loadedIds = useMemo(() => list.collectors.map((c) => c.id), [list.collectors]);

  // Prune the selection to the new result set once a filter change has loaded.
  const filterKey = JSON.stringify(list.listFilter);
  const prunedForKey = useRef(filterKey);
  useEffect(() => {
    if (prunedForKey.current === filterKey || list.isPlaceholderData || list.isLoading) {
      return;
    }
    prunedForKey.current = filterKey;
    setSelection((s) => (s.allMatching ? EMPTY_SELECTION : pruneSelection(s, loadedIds)));
  }, [filterKey, list.isPlaceholderData, list.isLoading, loadedIds]);

  const openCollector = useCallback(
    (id: string, extra: Record<string, string> = {}) => {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        [COLLECTOR_TAB_PARAM, ATTRIBUTE_ACTION_PARAM, COLLECTOR_HEALTH_PARAM].forEach((p) => next.delete(p));
        next.set(COLLECTOR_ID_PARAM, id);
        Object.entries(extra).forEach(([k, v]) => next.set(k, v));
        return next;
      });
    },
    [setParams]
  );

  const contextValue = useMemo<InventoryContextValue>(
    () => ({
      canWrite,
      allowSelect: canWrite,
      isSelected: (id) => isSelected(selection, id),
      toggleSelected: (id) => setSelection((s) => toggleSelected(s, id)),
      openCollector,
      requestDelete: setToDelete,
      activeCollectorId,
    }),
    [canWrite, selection, openCollector, activeCollectorId]
  );

  const columns = useMemo(
    () => [
      ...(canWrite ? [SELECT_COLUMN] : []),
      ...DATA_COLUMNS.filter((c) => !hiddenColumns.includes(c.id)),
      ACTIONS_COLUMN,
    ],
    [canWrite, hiddenColumns]
  );

  const count = selectedCount(selection, list.filteredTotalCount);
  const headerState = headerCheckboxState(selection, loadedIds);

  const bulkTarget: BulkTarget = selection.allMatching
    ? { kind: 'filter', filter: list.listFilter, excludeIds: [...selection.excludedIds], expectedCount: count }
    : { kind: 'ids', ids: [...selection.ids] };

  const filtered = hasAnyFilter(filters);
  const isFilterPending = list.isFetching && list.isPlaceholderData && !list.isFetchingNextPage;

  const emptyState: TableEmptyState = filters.search.trim()
    ? {
        title: 'No matching collectors',
        description: `Nothing in the inventory matches "${filters.search.trim()}".`,
        actionLabel: 'Clear search',
        onAction: inventory.clearSearch,
      }
    : hasNonSearchFilters(filters)
      ? {
          title: 'No matching collectors',
          description: 'Nothing in the inventory fits these filters. Loosen or clear them to see more.',
          actionLabel: 'Clear filters',
          onAction: inventory.clearFilters,
        }
      : { title: 'No matching collectors', description: 'Nothing in the inventory fits these filters.' };

  if (list.error && list.collectors.length === 0) {
    return (
      <Alert severity="error" title="Could not load the collector list">
        {errorMessage(list.error)}
      </Alert>
    );
  }

  if (list.isLoading && list.collectors.length === 0) {
    return <LoadingPlaceholder text="Loading collectors" />;
  }

  // Onboarding when the fleet is empty (but never when a filter hides everything, or the
  // controls needed to clear it would disappear).
  if (!filtered && !list.isLoading && !list.isPlaceholderData && list.collectors.length === 0) {
    return (
      <div className={styles.emptyCollectorList} data-testid="inventory-empty">
        <h2>Your fleet is empty</h2>
        <div>
          Set up Grafana Alloy with its remotecfg block pointing at this plugin. Once a collector checks in, you can
          configure, organise and watch it from here alongside the rest of your fleet.
        </div>
        <Button onClick={onInstallAlloyClick} className={styles.installButton} data-testid="install-alloy-button">
          Install Alloy
        </Button>
      </div>
    );
  }

  return (
    <InventoryContext.Provider value={contextValue}>
      <Stack direction="column">
        <CollectorListBar
          inventory={inventory}
          showTypeFilter={hasOtel || filters.collectorType !== null}
          hiddenColumns={hiddenColumns}
          onHiddenColumnsChange={setHiddenColumns}
          loadedCount={list.collectors.length}
          hasNextPage={list.hasNextPage}
          totalCount={list.totalCount}
          filteredTotalCount={list.filteredTotalCount}
          isFilteredTotalLoading={list.isFilteredTotalLoading}
          hasActiveFilters={filtered}
          selectedCount={canWrite ? count : 0}
          onAddCollectorClick={onInstallAlloyClick}
          onBulkEdit={() => setBulkModal('edit')}
          onBulkDelete={() => setBulkModal('delete')}
        />
        {canWrite &&
          count > 0 &&
          list.filteredTotalCount !== undefined &&
          list.filteredTotalCount > list.collectors.length && (
            <Alert severity="info" title="" bottomSpacing={0}>
              <Stack direction="row" alignItems="center" gap={1} wrap="wrap">
                <span>
                  {selection.allMatching ? (
                    <>
                      Every one of the <strong>{count}</strong> matching collectors is selected.
                    </>
                  ) : (
                    <>
                      <strong>{count}</strong> {count === 1 ? 'collector' : 'collectors'} on this page selected.
                    </>
                  )}
                </span>
                <Button
                  variant="secondary"
                  fill="text"
                  size="sm"
                  onClick={() => setSelection(selection.allMatching ? EMPTY_SELECTION : selectAllMatching())}
                >
                  {selection.allMatching
                    ? 'Clear selection'
                    : `Extend to all ${list.filteredTotalCount} matching collectors`}
                </Button>
              </Stack>
            </Alert>
          )}
        <CollectorTable
          collectors={list.collectors}
          columns={columns}
          sort={sort}
          onSortChange={setSort}
          hasNextPage={list.hasNextPage}
          isFetchingNextPage={list.isFetchingNextPage}
          fetchNextPage={() => list.fetchNextPage()}
          isRefetching={isFilterPending}
          emptyState={emptyState}
          activeCollectorId={activeCollectorId}
          onRowClick={(c) => openCollector(c.id)}
          headerCheckbox={
            canWrite
              ? {
                  state: headerState,
                  onToggle: () => setSelection(headerState === 'none' ? selectIds(loadedIds) : EMPTY_SELECTION),
                }
              : undefined
          }
        />
      </Stack>

      {bulkModal === 'edit' && <BulkEditAttributesModal target={bulkTarget} onClose={() => setBulkModal(null)} />}
      {bulkModal === 'delete' && (
        <DeleteCollectorsModal
          target={bulkTarget}
          onClose={() => setBulkModal(null)}
          onDone={(failedIds) => setSelection(failedIds.length ? selectIds(failedIds) : EMPTY_SELECTION)}
        />
      )}
      {toDelete && (
        <DeleteCollectorModal
          collector={toDelete}
          onClose={() => setToDelete(null)}
          onDeleted={() => setSelection((s) => (isSelected(s, toDelete.id) ? toggleSelected(s, toDelete.id) : s))}
        />
      )}
    </InventoryContext.Provider>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  emptyCollectorList: css({
    margin: '0 auto',
    textAlign: 'center',
    marginTop: '10%',
    div: { maxWidth: 450, margin: '0 auto', textAlign: 'center' },
  }),
  installButton: css({ marginTop: theme.spacing(4) }),
});
