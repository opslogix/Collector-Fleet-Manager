import { css, cx } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, EmptyState, Icon, Spinner, Switch, Tooltip, useStyles2 } from '@grafana/ui';

import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import {
  buildDuplicateConfigurationUrl,
  buildPipelineDrawerUrl,
  buildPipelinesHistoryUrl,
  buildUpdateConfigurationUrl,
  EXTERNALLY_MANAGED_DUPLICATE_DENIED_TEXT,
  formatDateTime,
  formatTimeAgo,
  getModifiedDate,
  getSourceLabel,
  isPipelineDuplicateDisabled,
  isPipelineSourceReadOnly,
  PipelineDrawerTabs,
} from '../../utils/pipelines';
import { ActionButton } from '../shared/ActionButton';
import { ConfigTypeIcon, SourceIcon } from '../shared/icons';
import { MatcherBadges } from '../shared/MatcherBadges';
import { getTableStyles } from '../shared/tableStyles';
import { useLoadMoreSentinel } from '../shared/useLoadMoreSentinel';

export type PipelineSortColumn = 'name' | 'lastModified';
export interface PipelineSort {
  column: PipelineSortColumn;
  desc: boolean;
}

interface Props {
  pipelines: Pipeline[];
  sort: PipelineSort | null;
  onSortChange: (sort: PipelineSort | null) => void;
  selected: Set<string>;
  onSelectedChange: (selected: Set<string>) => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  isRefetching: boolean;
  highlightedName?: string | null;
  nameFilter: string;
  onClearFilter: () => void;
  onOpen: (pipeline: Pipeline, tab?: PipelineDrawerTabs) => void;
  onEdit: (pipeline: Pipeline) => void;
  onDuplicate: (pipeline: Pipeline) => void;
  onHistory: (pipeline: Pipeline) => void;
  onRemove: (pipeline: Pipeline) => void;
  onActiveChange: (pipeline: Pipeline) => void;
}

export function PipelinesTable({
  pipelines,
  sort,
  onSortChange,
  selected,
  onSelectedChange,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  isRefetching,
  highlightedName,
  nameFilter,
  onClearFilter,
  onOpen,
  onEdit,
  onDuplicate,
  onHistory,
  onRemove,
  onActiveChange,
}: Props) {
  const tableStyles = useStyles2(getTableStyles);
  const styles = useStyles2(getStyles);
  const canWrite = canWritePipelines();
  const showSource = pipelines.some((p) => !!getSourceLabel(p));
  const sentinel = useLoadMoreSentinel<HTMLTableRowElement>(hasNextPage && !isFetchingNextPage, fetchNextPage);

  const allSelected = pipelines.length > 0 && pipelines.every((p) => selected.has(p.name));
  const someSelected = pipelines.some((p) => selected.has(p.name));
  const columnCount = 5 + (canWrite ? 1 : 0) + (showSource ? 1 : 0);

  const toggleSort = (column: PipelineSortColumn) => {
    if (sort?.column !== column) {
      onSortChange({ column, desc: column === 'lastModified' });
    } else if (sort.desc === (column === 'lastModified')) {
      onSortChange({ column, desc: !sort.desc });
    } else {
      onSortChange(null);
    }
  };

  const sortHeader = (column: PipelineSortColumn, label: string) => {
    const active = sort?.column === column;
    const ariaSort = active ? (sort!.desc ? 'descending' : 'ascending') : 'none';
    return (
      <th aria-sort={ariaSort}>
        <button type="button" className={tableStyles.sortButton} onClick={() => toggleSort(column)}>
          {label}
          <Icon
            name={active ? (sort!.desc ? 'arrow-down' : 'arrow-up') : 'arrows-v'}
            size="sm"
            className={cx(!active && tableStyles.sortIconInactive)}
          />
        </button>
      </th>
    );
  };

  if (pipelines.length === 0 && !isRefetching) {
    return nameFilter ? (
      <EmptyState
        variant="not-found"
        message="No matching pipelines"
        button={<Button onClick={onClearFilter}>Clear search</Button>}
      >
        Nothing is named like &quot;{nameFilter}&quot;.
      </EmptyState>
    ) : (
      <EmptyState variant="call-to-action" message="No pipelines yet">
        Your first pipeline will show up here once you add it.
      </EmptyState>
    );
  }

  return (
    <div className={cx(tableStyles.scroll, styles.scroll)} style={{ opacity: isRefetching ? 0.6 : 1 }}>
      <table className={tableStyles.table} aria-label="Configuration pipelines" aria-busy={isRefetching}>
        <thead>
          <tr>
            {canWrite && (
              <th className={styles.checkboxCell}>
                <div className={styles.selectAll}>
                  <Checkbox
                    value={allSelected}
                    indeterminate={someSelected && !allSelected}
                    aria-label={someSelected ? 'Clear selection' : 'Select every loaded pipeline'}
                    onChange={() => onSelectedChange(someSelected ? new Set() : new Set(pipelines.map((p) => p.name)))}
                  />
                  {someSelected && hasNextPage && (
                    <Tooltip content="Selection covers only the rows loaded so far. Keep scrolling to load the rest of the results if you want them included.">
                      <Icon name="info-circle" size="sm" aria-label="Some results are not loaded yet" />
                    </Tooltip>
                  )}
                </div>
              </th>
            )}
            {sortHeader('name', 'Name')}
            <th>Matching attributes</th>
            {sortHeader('lastModified', 'Last modified')}
            {showSource && <th>Source</th>}
            <th>Active</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {pipelines.map((pipeline) => {
            const modified = getModifiedDate(pipeline);
            const readOnly = isPipelineSourceReadOnly(pipeline);
            const isSelected = selected.has(pipeline.name);
            return (
              <tr key={pipeline.name} className={cx(highlightedName === pipeline.name && tableStyles.highlightedRow)}>
                {canWrite && (
                  <td className={styles.checkboxCell}>
                    <Checkbox
                      value={isSelected}
                      aria-label={`Select ${pipeline.name}`}
                      onChange={() => {
                        const next = new Set(selected);
                        if (isSelected) {
                          next.delete(pipeline.name);
                        } else {
                          next.add(pipeline.name);
                        }
                        onSelectedChange(next);
                      }}
                    />
                  </td>
                )}
                <td>
                  <div className={styles.name}>
                    <ConfigTypeIcon configType={pipeline.configType} />
                    <a
                      href={buildPipelineDrawerUrl(pipeline.name)}
                      className={styles.nameLink}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey) {
                          return;
                        }
                        e.preventDefault();
                        onOpen(pipeline);
                      }}
                      data-testid={`pipeline-name-${pipeline.name}`}
                    >
                      {pipeline.name}
                    </a>
                  </div>
                </td>
                <td className={styles.matchers}>
                  <MatcherBadges
                    matchers={pipeline.matchers}
                    emptyText={
                      <i className={tableStyles.muted}>
                        Draft: add matching rules so collectors receive this pipeline.
                      </i>
                    }
                  />
                </td>
                <td className={styles.nowrap}>
                  <Tooltip content={formatDateTime(modified) || 'N/A'}>
                    <span>{formatTimeAgo(modified)}</span>
                  </Tooltip>
                </td>
                {showSource && (
                  <td>
                    <SourceIcon pipeline={pipeline} />
                  </td>
                )}
                <td>
                  <Tooltip
                    content={canWrite ? (pipeline.enabled ? 'Deactivate' : 'Activate') : PIPELINE_WRITE_DENIED_TEXT}
                  >
                    <span className={styles.switch}>
                      <Switch
                        value={!!pipeline.enabled}
                        disabled={!canWrite}
                        aria-label={`Switch ${pipeline.name} on or off`}
                        onChange={() => onActiveChange(pipeline)}
                      />
                    </span>
                  </Tooltip>
                </td>
                <td>
                  <div className={styles.actions}>
                    {readOnly || !canWrite || !pipeline.id ? (
                      <ActionButton
                        icon="eye"
                        tooltip="View"
                        ariaLabel="View pipeline"
                        href={buildPipelineDrawerUrl(pipeline.name, PipelineDrawerTabs.Configuration)}
                        onClick={() => onOpen(pipeline, PipelineDrawerTabs.Configuration)}
                      />
                    ) : (
                      <ActionButton
                        icon="edit"
                        tooltip="Edit"
                        ariaLabel="Edit pipeline"
                        href={buildUpdateConfigurationUrl(pipeline.id)}
                        onClick={() => onEdit(pipeline)}
                        testId={`edit-pipeline-${pipeline.name}`}
                      />
                    )}
                    <ActionButton
                      icon="copy"
                      tooltip="Duplicate"
                      ariaLabel="Duplicate pipeline"
                      allowed={canWrite}
                      disabledReason={
                        isPipelineDuplicateDisabled(pipeline) ? EXTERNALLY_MANAGED_DUPLICATE_DENIED_TEXT : undefined
                      }
                      href={pipeline.id ? buildDuplicateConfigurationUrl(pipeline.id) : undefined}
                      onClick={() => onDuplicate(pipeline)}
                    />
                    <ActionButton
                      icon="history"
                      tooltip="Pipeline history"
                      ariaLabel="View pipeline history"
                      href={buildPipelinesHistoryUrl(pipeline.id ?? pipeline.name)}
                      onClick={() => onHistory(pipeline)}
                    />
                    <ActionButton
                      icon="trash-alt"
                      tooltip="Delete"
                      ariaLabel="Delete pipeline"
                      allowed={canWrite}
                      onClick={() => onRemove(pipeline)}
                      testId={`delete-pipeline-${pipeline.name}`}
                    />
                  </div>
                </td>
              </tr>
            );
          })}
          {hasNextPage && (
            <tr ref={sentinel}>
              <td colSpan={columnCount} className={tableStyles.footerRow}>
                {isFetchingNextPage ? (
                  <Spinner inline />
                ) : (
                  <span className={tableStyles.muted}>Keep scrolling for more</span>
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  scroll: css({
    maxHeight: 'calc(100vh - 360px)',
    minHeight: 200,
  }),
  checkboxCell: css({
    width: theme.spacing(5),
  }),
  selectAll: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  }),
  name: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
  nameLink: css({
    color: theme.colors.text.link,
    '&:hover': {
      textDecoration: 'underline',
    },
  }),
  matchers: css({
    maxWidth: 480,
  }),
  nowrap: css({
    whiteSpace: 'nowrap',
  }),
  switch: css({
    display: 'inline-flex',
  }),
  actions: css({
    display: 'flex',
    justifyContent: 'flex-end',
    gap: theme.spacing(0.5),
  }),
});
