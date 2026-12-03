import { css } from '@emotion/css';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2, rangeUtil, TimeRange } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import {
  Alert,
  Button,
  Column,
  EmptyState,
  Icon,
  IconButton,
  Input,
  InteractiveTable,
  LoadingPlaceholder,
  Switch,
  TimeRangePicker,
  Tooltip,
  useStyles2,
} from '@grafana/ui';

import { HistoryEntry } from '../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { PipelineRevision_Operation } from '../../../../gen/pipeline/v2/pipeline_pb';
import { useAllRevisions } from '../../api/hooks';
import {
  buildPipelineHistoryDetailUrl,
  filterParam,
  formatDateTime,
  formatTimeAgo,
  getOperationText,
  toDate,
} from '../../utils/pipelines';
import { MatcherBadges } from '../shared/MatcherBadges';
import { filterRevisions } from './revisionOptions';
import { AuthorCell } from './AuthorCell';

const DEFAULT_RAW_RANGE = { from: 'now-30d', to: 'now' };

function defaultRange(): TimeRange {
  return rangeUtil.convertRawToRange(DEFAULT_RAW_RANGE);
}

export interface HistoryRow {
  revisionId: string;
  createdAt: number;
  name: string;
  pipelineId: string;
  operation: string;
  author: string;
  enabled: boolean;
  revision: HistoryEntry;
}

export function PipelinesHistoryView() {
  const styles = useStyles2(getStyles);
  const [params, setParams] = useSearchParams();
  const filterFromUrl = params.get(filterParam) ?? '';
  const [filter, setFilter] = useState(filterFromUrl);
  const [range, setRange] = useState<TimeRange>(defaultRange);

  // Keep the input in sync with back/forward navigation.
  const [syncedUrlFilter, setSyncedUrlFilter] = useState(filterFromUrl);
  if (syncedUrlFilter !== filterFromUrl) {
    setSyncedUrlFilter(filterFromUrl);
    setFilter(filterFromUrl);
  }

  const { data, isLoading, isError, refetch, isFetching } = useAllRevisions({
    from: range.from.toDate(),
    to: range.to.toDate(),
  });

  const rows = useMemo<HistoryRow[]>(
    () =>
      filterRevisions(data?.revisions ?? [], filter).map((r) => ({
        revisionId: r.revisionId,
        createdAt: toDate(r.createdAt)?.getTime() ?? 0,
        name: r.snapshot?.name ?? '',
        pipelineId: r.snapshot?.id ?? '',
        operation: getOperationText(r.operation),
        author: r.author ?? '',
        enabled: !!r.snapshot?.enabled,
        revision: r,
      })),
    [data, filter]
  );

  const onFilterChange = (value: string) => {
    setFilter(value);
    setParams(
      (p) => {
        if (value) {
          p.set(filterParam, value);
        } else {
          p.delete(filterParam);
        }
        return p;
      },
      { replace: true }
    );
  };

  const isRangeDefault = range.raw.from === DEFAULT_RAW_RANGE.from && range.raw.to === DEFAULT_RAW_RANGE.to;

  const openRow = (row: HistoryRow) =>
    locationService.push(
      buildPipelineHistoryDetailUrl({ pipelineId: row.pipelineId, revisionId: row.revisionId, filter: filter || null })
    );

  const columns = useMemo<Array<Column<HistoryRow>>>(() => {
    const clickable = (row: HistoryRow, content: React.ReactNode) => (
      <div
        className={styles.clickable}
        role="link"
        tabIndex={0}
        aria-label={`Open ${row.name} at revision ${row.revisionId}`}
        onClick={() => openRow(row)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            openRow(row);
          }
        }}
      >
        {content}
      </div>
    );
    return [
      {
        id: 'createdAt',
        header: 'Created at',
        sortType: 'number',
        cell: ({ row: { original } }) =>
          clickable(
            original,
            <Tooltip content={formatTimeAgo(new Date(original.createdAt))}>
              <span>{formatDateTime(new Date(original.createdAt))}</span>
            </Tooltip>
          ),
      },
      {
        id: 'name',
        header: 'Pipeline name',
        sortType: 'alphanumeric',
        cell: ({ row: { original } }) => clickable(original, <span>{original.name}</span>),
      },
      {
        id: 'pipelineId',
        header: 'Pipeline ID',
        sortType: 'alphanumeric',
        cell: ({ row: { original } }) => clickable(original, <span>{original.pipelineId}</span>),
      },
      {
        id: 'operation',
        header: 'Event',
        sortType: 'alphanumeric',
        cell: ({ row: { original } }) => clickable(original, <span>{original.operation}</span>),
      },
      {
        id: 'author',
        header: 'Changed by',
        sortType: 'alphanumeric',
        cell: ({ row: { original } }) => clickable(original, <AuthorCell author={original.author} />),
      },
      {
        id: 'enabled',
        header: 'Active',
        cell: ({ row: { original } }) => (
          <Tooltip
            content={
              original.revision.operation === PipelineRevision_Operation.DELETE
                ? 'Shows whether the pipeline was switched on when it was deleted.'
                : 'This is a historical record and is read-only. Switch pipelines on or off from the Remote configuration tab.'
            }
          >
            <span className={styles.inline}>
              <Switch
                value={original.enabled}
                disabled
                onChange={() => {}}
                aria-label="Whether the pipeline was active in this revision"
              />
            </span>
          </Tooltip>
        ),
      },
      {
        id: 'matchers',
        header: 'Matching attributes',
        cell: ({ row: { original } }) =>
          // Matchers are not shown for deletion events.
          original.revision.operation !== PipelineRevision_Operation.DELETE
            ? clickable(original, <MatcherBadges matchers={original.revision.snapshot?.matchers ?? []} />)
            : null,
      },
      {
        id: 'details',
        header: '',
        disableGrow: true,
        cell: ({ row: { original } }) => (
          <Tooltip content="Pipeline history details">
            <Button icon="history" variant="secondary" size="sm" onClick={() => openRow(original)}>
              History details
            </Button>
          </Tooltip>
        ),
      },
    ];
    // openRow only depends on filter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styles, filter]);

  const hasFilter = !!filter.trim();

  return (
    <div>
      <div className={styles.controls}>
        <div className={styles.search}>
          <Input
            value={filter}
            onChange={(e) => onFilterChange(e.currentTarget.value)}
            prefix={<Icon name="search" />}
            suffix={
              filter ? (
                <IconButton name="times" size="sm" aria-label="Clear filter" onClick={() => onFilterChange('')} />
              ) : undefined
            }
            placeholder="Filter by name, ID or attribute"
            aria-label="Filter by name, ID or attribute"
          />
        </div>
        <TimeRangePicker
          value={range}
          onChange={setRange}
          onChangeTimeZone={() => {}}
          onMoveBackward={() => {}}
          onMoveForward={() => {}}
          onZoom={() => {}}
          isOnCanvas
          hideQuickRanges={false}
        />
        <IconButton
          name="sync"
          aria-label="Refresh"
          tooltip="Refresh"
          onClick={() => {
            // Re-resolve relative ranges such as "now-30d" so a refresh includes the latest revisions.
            const next = rangeUtil.convertRawToRange(range.raw);
            if (next.from.valueOf() === range.from.valueOf() && next.to.valueOf() === range.to.valueOf()) {
              refetch();
            } else {
              setRange(next);
            }
          }}
          disabled={isFetching}
        />
        {(hasFilter || !isRangeDefault) && (
          <Button
            icon="times-circle"
            fill="text"
            onClick={() => {
              onFilterChange('');
              setRange(defaultRange());
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {isError && (
        <Alert severity="error" title="Error">
          The revision history could not be loaded.
        </Alert>
      )}
      {data?.truncated && (
        <Alert severity="info" title="Older revisions are hidden">
          Too many results to show at once. Pick a shorter time range to reach earlier entries.
        </Alert>
      )}
      {isLoading ? (
        <LoadingPlaceholder text="Fetching revisions" />
      ) : rows.length > 0 ? (
        <InteractiveTable
          columns={columns}
          data={rows}
          getRowId={(r) => r.revisionId}
          pageSize={25}
          initialSortBy={[{ id: 'createdAt', desc: true }]}
        />
      ) : (
        !isError && (
          <EmptyState
            variant="not-found"
            hideImage
            message={hasFilter ? 'No matching revisions' : 'No pipeline history'}
            button={hasFilter ? <Button onClick={() => onFilterChange('')}>Clear search</Button> : undefined}
          >
            {hasFilter
              ? `Nothing in this range matches "${filter}".`
              : (data?.revisions.length ?? 0) === 0 && isRangeDefault
                ? 'Pipelines have not changed during the past 30 days.'
                : 'Pipelines did not change during this period.'}
          </EmptyState>
        )
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  controls: css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  }),
  search: css({
    flex: '1 1 320px',
    maxWidth: 600,
  }),
  clickable: css({
    cursor: 'pointer',
  }),
  inline: css({
    display: 'inline-flex',
  }),
});
