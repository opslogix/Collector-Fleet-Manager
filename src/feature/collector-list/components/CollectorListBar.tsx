import React from 'react';

import { Button, Spinner, Stack, Tooltip } from '@grafana/ui';

import { InventoryFiltersApi } from '../hooks/useInventoryFilters';
import { ColumnId } from '../types';
import { getActiveCollectorCountText, getTotalCollectorCountText } from '../utils/countText';
import { useInventoryContext } from './InventoryContext';
import { AttributeFilterPanel } from './bar/AttributeFilterPanel';
import { ColumnPicker } from './bar/ColumnPicker';
import { CollectorTypeSelect, StatusFilter } from './bar/Filters';
import { SearchInput } from './bar/SearchInput';

interface Props {
  inventory: InventoryFiltersApi;
  showTypeFilter: boolean;
  hiddenColumns: ColumnId[];
  onHiddenColumnsChange: (hidden: ColumnId[]) => void;
  loadedCount: number;
  hasNextPage: boolean;
  totalCount?: number;
  filteredTotalCount?: number;
  isFilteredTotalLoading: boolean;
  hasActiveFilters: boolean;
  selectedCount: number;
  onAddCollectorClick: () => void;
  onBulkEdit: () => void;
  onBulkDelete: () => void;
}

export function CollectorListBar({
  inventory,
  showTypeFilter,
  hiddenColumns,
  onHiddenColumnsChange,
  loadedCount,
  hasNextPage,
  totalCount,
  filteredTotalCount,
  isFilteredTotalLoading,
  hasActiveFilters,
  selectedCount,
  onAddCollectorClick,
  onBulkEdit,
  onBulkDelete,
}: Props) {
  const { canWrite } = useInventoryContext();
  const { filters } = inventory;
  const showsActiveCount = hasActiveFilters || selectedCount > 0;
  const countText = showsActiveCount
    ? getActiveCollectorCountText({
        selectedCount,
        loadedCount,
        hasNextPage,
        totalCount: filteredTotalCount,
        isTotalLoading: isFilteredTotalLoading,
      })
    : getTotalCollectorCountText(totalCount ?? loadedCount);

  return (
    <Stack direction="column">
      <Stack alignItems="center" justifyContent="space-between">
        <span role="status" aria-live="polite" data-testid="collector-count">
          {countText}
          {showsActiveCount && hasNextPage && filteredTotalCount === undefined && isFilteredTotalLoading && (
            <Spinner inline size="xs" />
          )}
        </span>
        <SearchInput value={filters.search} onChange={inventory.setSearch} placeholder="Filter by collector ID" />
        <Stack direction="row" gap={1} alignItems="center">
          <ColumnPicker hidden={hiddenColumns} onChange={onHiddenColumnsChange} />
          <Button onClick={onAddCollectorClick} data-testid="add-collector-button">
            Add collector
          </Button>
        </Stack>
      </Stack>
      <Stack direction="row" wrap="wrap" justifyContent="space-between" alignItems="center">
        <Stack direction="row" wrap="wrap" alignItems="center">
          {showTypeFilter && (
            <CollectorTypeSelect value={filters.collectorType} onChange={inventory.setCollectorType} />
          )}
          <StatusFilter value={filters.statuses} onChange={inventory.setStatuses} />
          <AttributeFilterPanel rows={inventory.attributeRows} onChange={inventory.setAttributeRows} />
        </Stack>
        {canWrite && selectedCount > 0 && (
          <Stack direction="row" gap={1}>
            <Tooltip content="Change remote attributes of the selection">
              <Button icon="edit" variant="secondary" aria-label="Edit remote attributes" onClick={onBulkEdit} />
            </Tooltip>
            <Tooltip content="Remove the selected collectors">
              <Button
                icon="trash-alt"
                variant="secondary"
                aria-label="Delete selected collectors"
                onClick={onBulkDelete}
              >
                Delete ({selectedCount})
              </Button>
            </Tooltip>
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}
