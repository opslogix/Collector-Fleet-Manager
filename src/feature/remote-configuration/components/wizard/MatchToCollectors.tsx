import { css } from '@emotion/css';
import React, { useEffect, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Field, Spinner, Switch, useStyles2 } from '@grafana/ui';

import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { useMatchedCollectors } from '../../api/hooks';
import { emptyMatcherRow, matchersToRows, MatcherRow, rowsToMatchers, validateMatcherRow } from '../../utils/matchers';
import { matchedCollectorCountText } from '../drawer/MatchedCollectorsTab';
import { CollectorsTable } from '../shared/CollectorsTable';
import { MatcherEditor } from './MatcherEditor';
import { useWizard } from './wizardState';

export function MatchToCollectors({ readOnly }: { readOnly: boolean }) {
  const styles = useStyles2(getStyles);
  const { state, dispatch } = useWizard();
  const canWrite = canWritePipelines();
  const editable = canWrite && !readOnly;
  const [rows, setRows] = useState<MatcherRow[]>(() => {
    const initial = matchersToRows(state.data.matchers);
    // Start with one empty row so the editor is immediately usable.
    return initial.length > 0 ? initial : [emptyMatcherRow()];
  });
  const matchers = state.data.matchers;

  // Debounce the collector lookup while typing.
  const [debouncedMatchers, setDebouncedMatchers] = useState(matchers);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedMatchers(matchers), 300);
    return () => clearTimeout(t);
  }, [matchers]);

  const onRowsChange = (next: MatcherRow[]) => {
    setRows(next);
    if (next.every((r) => !validateMatcherRow(r))) {
      dispatch({ type: 'setMatchers', matchers: rowsToMatchers(next) });
    }
  };

  const hasMatchers = debouncedMatchers.length > 0;
  const { collectors, totalCount, isLoading, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, error } =
    useMatchedCollectors({ matchers: debouncedMatchers, enabled: hasMatchers });

  return (
    <div className={styles.container}>
      <h4>Target collectors</h4>
      <p>Collectors whose attributes satisfy every rule below receive this pipeline.</p>
      <div className={styles.matchers}>
        <MatcherEditor
          rows={rows}
          onChange={onRowsChange}
          disabled={!editable}
          disabledReason={!canWrite ? PIPELINE_WRITE_DENIED_TEXT : undefined}
        />
      </div>
      <Field label="Active" description="When switched on, saving sends the pipeline to every collector it matches.">
        <Switch
          value={state.data.enabled}
          disabled={!editable}
          onChange={(e) => dispatch({ type: 'setEnabled', enabled: e.currentTarget.checked })}
          aria-label="Active"
        />
      </Field>

      {hasMatchers ? (
        error ? (
          <Alert severity="error" title="Could not look up collectors">
            The collector search failed. Wait a moment and retry.
          </Alert>
        ) : (
          <>
            <div className={styles.count} role="status" aria-live="polite">
              {matchedCollectorCountText(collectors.length, !!hasNextPage, totalCount)}
              {isFetching && !isFetchingNextPage && <Spinner inline size="xs" className={styles.spinner} />}
            </div>
            <CollectorsTable
              collectors={collectors}
              isLoading={isLoading}
              isRefetching={isFetching && !isFetchingNextPage && !isLoading}
              hasNextPage={!!hasNextPage}
              isFetchingNextPage={isFetchingNextPage}
              fetchNextPage={fetchNextPage}
              emptyMessage="Nothing matches yet. Collectors that register later with these attributes will pick the pipeline up automatically."
            />
          </>
        )
      ) : (
        <Alert
          severity="info"
          className={styles.noMatchers}
          title="Add a rule above to preview which collectors it targets."
        >
          Without any rules the pipeline is stored as a draft and no collector receives it.
        </Alert>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    paddingBottom: theme.spacing(2),
  }),
  matchers: css({
    margin: theme.spacing(3, 0),
  }),
  count: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    marginBottom: theme.spacing(1),
  }),
  spinner: css({
    marginLeft: theme.spacing(1),
  }),
  noMatchers: css({
    maxWidth: 560,
    margin: `${theme.spacing(6)} auto ${theme.spacing(4)}`,
  }),
});
