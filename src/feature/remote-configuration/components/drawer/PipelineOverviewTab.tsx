import { css, cx } from '@emotion/css';
import React, { Suspense } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { LinkButton, LoadingPlaceholder, useStyles2 } from '@grafana/ui';

import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { PipelineGraph } from '../../utils/pipelineGraph';
import {
  buildPipelineHistoryDetailUrl,
  formatDateTime,
  getSourceLabel,
  NavigationOrigin,
  toDate,
} from '../../utils/pipelines';
import { configTypeLabel } from '../shared/icons';
import { MatcherBadges } from '../shared/MatcherBadges';
import { LazyPipelineGraphView } from './LazyPipelineGraphView';

interface Props {
  pipeline: Pipeline;
  graph: PipelineGraph | null;
}

export function PipelineOverviewTab({ pipeline, graph }: Props) {
  const styles = useStyles2(getStyles);
  const createdAt = toDate(pipeline.createdAt);
  const updatedAt = toDate(pipeline.updatedAt);
  const sourceLabel = getSourceLabel(pipeline);
  const showGraph = !!graph && graph.nodes.length > 0;
  const fieldStyle = showGraph ? styles.field : styles.section;

  const sourceField = sourceLabel ? (
    <div className={fieldStyle}>
      <dt className={styles.label}>Source</dt>
      <dd className={styles.value}>{sourceLabel}</dd>
    </div>
  ) : null;

  return (
    <div className={cx(styles.container, showGraph && styles.containerGraph)}>
      <dl className={showGraph ? styles.grid : styles.list}>
        <div className={fieldStyle}>
          <dt className={styles.label}>Configuration type</dt>
          <dd className={styles.value}>{configTypeLabel(pipeline.configType)}</dd>
        </div>
        <div className={fieldStyle}>
          <dt className={styles.label}>Matching attributes</dt>
          <dd className={styles.value}>
            <MatcherBadges
              matchers={pipeline.matchers}
              emptyText={<span className={styles.muted}>None yet, so this pipeline is a draft</span>}
            />
          </dd>
        </div>
        {!showGraph && sourceField}
        {createdAt && (
          <div className={fieldStyle}>
            <dt className={styles.label}>Created</dt>
            <dd className={styles.value}>{formatDateTime(createdAt)}</dd>
          </div>
        )}
        {updatedAt && (
          <div className={fieldStyle}>
            <dt className={styles.label}>Last modified</dt>
            <dd className={styles.value}>{formatDateTime(updatedAt)}</dd>
          </div>
        )}
        {showGraph && sourceField}
      </dl>

      {pipeline.id && (
        <LinkButton
          href={buildPipelineHistoryDetailUrl({ pipelineId: pipeline.id, from: NavigationOrigin.Drawer })}
          variant="secondary"
          size="sm"
          icon="history"
          fill="outline"
          className={styles.historyButton}
        >
          Revision history
        </LinkButton>
      )}

      {showGraph && (
        <figure className={styles.graphFigure}>
          <div className={styles.graphSection}>
            <Suspense fallback={<LoadingPlaceholder text="Drawing graph..." />}>
              <LazyPipelineGraphView graph={graph!} />
            </Suspense>
          </div>
          <figcaption className={styles.caption}>
            Illustration only: the moving edges show how components are wired together, not real traffic or the state of
            any collector.
          </figcaption>
        </figure>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
  }),
  containerGraph: css({
    height: 'calc(100dvh - 220px)',
    minHeight: 480,
  }),
  list: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(3),
    margin: 0,
  }),
  grid: css({
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: theme.spacing(2),
    margin: 0,
  }),
  section: css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: theme.spacing(0.5),
  }),
  field: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
  }),
  label: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  value: css({
    margin: 0,
  }),
  muted: css({
    color: theme.colors.text.secondary,
    fontStyle: 'italic',
  }),
  historyButton: css({
    alignSelf: 'flex-start',
  }),
  graphFigure: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
    flex: 1,
    minHeight: 0,
    margin: 0,
  }),
  graphSection: css({
    flex: 1,
    minHeight: 0,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    overflow: 'hidden',
  }),
  caption: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
