import { css } from '@emotion/css';
import React, { useEffect, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { Alert, Icon, IconButton, Input, Spinner, Stack, useStyles2 } from '@grafana/ui';

import { FLEET_INVENTORY_URL } from '../../../../constants';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { useMatchedCollectors } from '../../api/hooks';
import { collectorIdSearchParam } from '../../utils/pipelines';
import { CollectorsTable } from '../shared/CollectorsTable';

export function matchedCollectorCountText(count: number, hasNextPage: boolean, total?: number): string {
  if (hasNextPage) {
    return `Showing ${count} of ${total ?? 'many'} collectors`;
  }
  return `${count} collector${count === 1 ? '' : 's'} in scope`;
}

export function MatchedCollectorsTab({ pipeline }: { pipeline: Pipeline }) {
  if (pipeline.matchers.length === 0) {
    return (
      <Alert severity="info" title="No collectors are targeted">
        Add matching rules by editing the pipeline; until then it stays a draft.
      </Alert>
    );
  }
  return <MatchedCollectorsContent pipeline={pipeline} />;
}

function MatchedCollectorsContent({ pipeline }: { pipeline: Pipeline }) {
  const styles = useStyles2(getStyles);
  const [search, setSearch] = useState('');
  const [committed, setCommitted] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setCommitted(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { collectors, totalCount, isLoading, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, error } =
    useMatchedCollectors({ matchers: pipeline.matchers, search: committed });

  if (error) {
    return (
      <Alert severity="error" title="Could not look up collectors">
        The collector search failed. Wait a moment and retry.
      </Alert>
    );
  }

  return (
    <Stack direction="column" gap={2}>
      <div className={styles.search}>
        <Input
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          prefix={<Icon name="search" />}
          suffix={
            search ? (
              <IconButton name="times" size="sm" aria-label="Clear search" onClick={() => setSearch('')} />
            ) : undefined
          }
          placeholder="Filter by collector ID"
          aria-label="Filter by collector ID"
        />
      </div>
      <span className={styles.count} role="status" aria-live="polite">
        {matchedCollectorCountText(collectors.length, !!hasNextPage, totalCount)}
        {isFetching && !isFetchingNextPage && <Spinner inline size="xs" className={styles.spinner} />}
      </span>
      <CollectorsTable
        collectors={collectors}
        isLoading={isLoading}
        hasNextPage={!!hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        fetchNextPage={fetchNextPage}
        emptyMessage={
          committed
            ? `None of the targeted collectors has an ID like "${committed}".`
            : 'These rules do not target any collector right now.'
        }
        onClickCollector={(c) =>
          locationService.push(`${FLEET_INVENTORY_URL}?${new URLSearchParams({ [collectorIdSearchParam]: c.id })}`)
        }
        maxHeight="calc(100dvh - 340px)"
      />
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  search: css({
    maxWidth: 400,
  }),
  count: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  spinner: css({
    marginLeft: theme.spacing(1),
  }),
});
