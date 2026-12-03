import { cx } from '@emotion/css';
import React from 'react';

import { Badge, BadgeColor, LoadingPlaceholder, Spinner, useStyles2 } from '@grafana/ui';

import { Collector } from '../../../../gen/collector/v2/collector_pb';
import { MatcherBadges } from './MatcherBadges';
import { getTableStyles } from './tableStyles';
import { useLoadMoreSentinel } from './useLoadMoreSentinel';

export function collectorStatus(collector: Collector): { text: string; color: BadgeColor } {
  if (collector.markedInactiveAt) {
    return { text: 'Inactive', color: 'darkgrey' };
  }
  switch (collector.state?.status) {
    case 'healthy':
      return { text: 'Healthy', color: 'green' };
    case 'warning':
      return { text: 'Warning', color: 'orange' };
    case 'error':
      return { text: 'Unhealthy', color: 'red' };
    default:
      return { text: 'Unknown', color: 'darkgrey' };
  }
}

function collectorAttributeBadges(collector: Collector): string[] {
  const remote = Object.entries(collector.remoteAttributes).map(([k, v]) => `${k}=${v}`);
  const local = Object.entries(collector.localAttributes)
    .filter(([k]) => !k.startsWith('collector.'))
    .map(([k, v]) => `${k}=${v}`);
  return [...remote, ...local];
}

interface Props {
  collectors: Collector[];
  isLoading: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  onClickCollector?: (collector: Collector) => void;
  emptyMessage?: React.ReactNode;
  maxHeight?: number | string;
  isRefetching?: boolean;
}

export function CollectorsTable({
  collectors,
  isLoading,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  onClickCollector,
  emptyMessage = 'No collectors to show',
  maxHeight = 480,
  isRefetching,
}: Props) {
  const styles = useStyles2(getTableStyles);
  const sentinel = useLoadMoreSentinel<HTMLTableRowElement>(hasNextPage && !isFetchingNextPage, fetchNextPage);

  if (isLoading && collectors.length === 0) {
    return <LoadingPlaceholder text="Fetching collectors..." />;
  }

  return (
    <div className={styles.scroll} style={{ maxHeight, opacity: isRefetching ? 0.6 : 1 }}>
      <table className={styles.table} aria-label="Collectors">
        <thead>
          <tr>
            <th>Status</th>
            <th>Collector ID</th>
            <th>Version</th>
            <th>OS</th>
            <th>Attributes</th>
          </tr>
        </thead>
        <tbody>
          {collectors.length === 0 && (
            <tr>
              <td colSpan={5} className={styles.footerRow}>
                {emptyMessage}
              </td>
            </tr>
          )}
          {collectors.map((c) => {
            const status = collectorStatus(c);
            return (
              <tr
                key={c.id}
                className={cx(onClickCollector && styles.clickableRow)}
                onClick={onClickCollector ? () => onClickCollector(c) : undefined}
              >
                <td>
                  <Badge text={status.text} color={status.color} />
                </td>
                <td>{c.name && c.name !== c.id ? `${c.id} (${c.name})` : c.id}</td>
                <td>{c.localAttributes['collector.version'] ?? '—'}</td>
                <td>{c.localAttributes['collector.os'] ?? '—'}</td>
                <td>
                  <MatcherBadges matchers={collectorAttributeBadges(c)} max={3} emptyText="—" />
                </td>
              </tr>
            );
          })}
          {hasNextPage && (
            <tr ref={sentinel}>
              <td colSpan={5} className={styles.footerRow}>
                {isFetchingNextPage ? (
                  <Spinner inline />
                ) : (
                  <span className={styles.muted}>Keep scrolling for more</span>
                )}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
