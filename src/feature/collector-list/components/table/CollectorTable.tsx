import { css, cx, keyframes } from '@emotion/css';
import React, { useEffect, useRef } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, EmptyState, Icon, Spinner, useStyles2 } from '@grafana/ui';

import { Collector } from '../../../../gen/collector/v2/collector_pb';
import { ColumnId, SortableColumnId, SortState } from '../../types';
import { HeaderCheckboxState } from '../../utils/selection';
import { ColumnDef } from './columns';

export interface TableEmptyState {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface Props {
  collectors: Collector[];
  columns: ColumnDef[];
  sort: SortState;
  onSortChange: (sort: SortState) => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  /** A filter / sort change is loading: dim the rows. */
  isRefetching?: boolean;
  emptyState: TableEmptyState;
  headerCheckbox?: { state: HeaderCheckboxState; onToggle: () => void };
  activeCollectorId: string | null;
  onRowClick: (collector: Collector) => void;
}

/** Ignore row clicks that started on an interactive control inside the row. */
function isInteractiveTarget(target: EventTarget | null, row: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== row) {
    if (['BUTTON', 'A', 'INPUT', 'LABEL', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function CollectorTable({
  collectors,
  columns,
  sort,
  onSortChange,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  isRefetching = false,
  emptyState,
  headerCheckbox,
  activeCollectorId,
  onRowClick,
}: Props) {
  const styles = useStyles2(getStyles);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Infinite scroll: load the next page when the sentinel below the table becomes visible.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const onHeaderClick = (id: SortableColumnId) => {
    if (sort.id === id) {
      onSortChange({ id, desc: !sort.desc });
    } else {
      onSortChange({ id, desc: id === ColumnId.LastModified });
    }
  };

  return (
    <div className={styles.wrapper}>
      {isRefetching && (
        <div className={styles.loadingBar} role="progressbar" aria-label="Loading collectors">
          <div className={styles.loadingBarInner} />
        </div>
      )}
      <table className={cx(styles.table, isRefetching && styles.dimmed)} aria-label="Collector list">
        <thead>
          <tr>
            {columns.map((col) => {
              const isSorted = col.sortable && sort.id === col.id;
              return (
                <th
                  key={col.id}
                  className={styles.th}
                  style={col.width ? { width: col.width } : undefined}
                  aria-sort={isSorted ? (sort.desc ? 'descending' : 'ascending') : undefined}
                >
                  {col.id === ColumnId.Select && headerCheckbox ? (
                    <Checkbox
                      value={headerCheckbox.state !== 'none'}
                      indeterminate={headerCheckbox.state === 'some'}
                      onChange={headerCheckbox.onToggle}
                      aria-label={headerCheckbox.state === 'none' ? 'Select all collectors' : 'Deselect all collectors'}
                    />
                  ) : col.sortable ? (
                    <button
                      type="button"
                      className={styles.sortButton}
                      onClick={() => onHeaderClick(col.id as SortableColumnId)}
                    >
                      {col.header}
                      {isSorted && <Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} size="sm" />}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {collectors.map((collector) => (
            <tr
              key={collector.id}
              className={cx(styles.row, collector.id === activeCollectorId && styles.activeRow)}
              data-testid={`collector-row-${collector.id}`}
              onClick={(e) => {
                if (!isInteractiveTarget(e.target, e.currentTarget)) {
                  onRowClick(collector);
                }
              }}
            >
              {columns.map((col) => (
                <td key={col.id} className={styles.td}>
                  {col.render(collector)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {collectors.length === 0 && !isRefetching && (
        <div className={styles.empty}>
          <EmptyState
            variant="not-found"
            message={emptyState.title}
            button={
              emptyState.onAction && emptyState.actionLabel ? (
                <Button variant="secondary" onClick={emptyState.onAction}>
                  {emptyState.actionLabel}
                </Button>
              ) : undefined
            }
          >
            {emptyState.description}
          </EmptyState>
        </div>
      )}
      <div ref={sentinelRef} className={styles.sentinel}>
        {isFetchingNextPage && <Spinner inline />}
        {hasNextPage && !isFetchingNextPage && collectors.length > 0 && (
          <Button variant="secondary" fill="text" size="sm" onClick={() => fetchNextPage()}>
            Load more collectors
          </Button>
        )}
      </div>
    </div>
  );
}

const slide = keyframes({ from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(340%)' } });

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ position: 'relative', width: '100%', overflowX: 'auto' }),
  loadingBar: css({ position: 'absolute', top: 0, left: 0, right: 0, height: 2, overflow: 'hidden', zIndex: 2 }),
  loadingBarInner: css({
    width: '30%',
    height: '100%',
    background: theme.colors.primary.main,
    animation: `${slide} 1.2s ease-in-out infinite`,
  }),
  table: css({ width: '100%', borderCollapse: 'collapse' }),
  dimmed: css({ opacity: 0.6, pointerEvents: 'none' }),
  th: css({
    textAlign: 'left',
    padding: theme.spacing(1),
    fontWeight: theme.typography.fontWeightMedium,
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    whiteSpace: 'nowrap',
    position: 'sticky',
    top: 0,
    background: theme.colors.background.primary,
    zIndex: 1,
  }),
  sortButton: css({
    background: 'none',
    border: 'none',
    padding: 0,
    color: theme.colors.text.link,
    fontWeight: theme.typography.fontWeightMedium,
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    cursor: 'pointer',
  }),
  row: css({
    cursor: 'pointer',
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    '&:hover': { background: theme.colors.action.hover },
  }),
  activeRow: css({ background: theme.colors.action.selected }),
  td: css({ padding: theme.spacing(1), verticalAlign: 'middle' }),
  empty: css({ padding: theme.spacing(4, 0) }),
  sentinel: css({
    display: 'flex',
    justifyContent: 'center',
    minHeight: theme.spacing(4),
    paddingTop: theme.spacing(1),
  }),
});
