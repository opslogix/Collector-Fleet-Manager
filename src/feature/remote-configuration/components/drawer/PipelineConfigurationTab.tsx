import { css } from '@emotion/css';
import React, { Suspense, useCallback, useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Icon, LoadingPlaceholder, useStyles2 } from '@grafana/ui';

import { Pipeline, PipelineSource_SourceType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { findBlockPositions } from '../../utils/alloyParser';
import { PipelineGraph } from '../../utils/pipelineGraph';
import { getSourceLabel, isPipelineSourceReadOnly } from '../../utils/pipelines';
import { ConfigEditor } from '../editor/ConfigEditor';
import { CopyButton } from '../shared/CopyButton';
import { LazyPipelineGraphView } from './LazyPipelineGraphView';

interface Props {
  pipeline: Pipeline;
  graph: PipelineGraph | null;
}

export function PipelineConfigurationTab({ pipeline, graph }: Props) {
  const styles = useStyles2(getStyles);
  const [scrollTarget, setScrollTarget] = useState<{ line: number; seq: number }>();
  const [selected, setSelected] = useState<string | null>(null);
  const hasGraph = !!graph && graph.nodes.length > 0;

  const positions = useMemo(
    () => (hasGraph && pipeline.contents ? findBlockPositions(pipeline.contents) : null),
    [hasGraph, pipeline.contents]
  );

  const onNodeClick = useCallback(
    (nodeId: string) => {
      const range = positions?.get(nodeId);
      if (range) {
        setScrollTarget((prev) => ({ line: range.startLine, seq: (prev?.seq ?? 0) + 1 }));
        setSelected(nodeId);
      }
    },
    [positions]
  );

  const sourceLabel = getSourceLabel(pipeline);
  const showBanner =
    isPipelineSourceReadOnly(pipeline) && sourceLabel && pipeline.source?.type !== PipelineSource_SourceType.GRAFANA;

  if (!pipeline.contents) {
    return <span className={styles.empty}>This pipeline is empty</span>;
  }

  return (
    <div className={styles.wrapper}>
      {showBanner && (
        <Alert
          severity="info"
          title={`${sourceLabel} owns this pipeline. Make changes there so they are not lost on the next sync.`}
        />
      )}
      {hasGraph && (
        <div className={styles.graphPanel}>
          <div className={styles.graphCanvas}>
            <Suspense fallback={<LoadingPlaceholder text="Drawing graph..." />}>
              <LazyPipelineGraphView graph={graph!} onNodeClick={onNodeClick} hideLegend />
            </Suspense>
          </div>
          <div className={styles.graphHint} aria-live="polite">
            <Icon name="info-circle" size="sm" />
            <span>{selected ? `Showing ${selected}` : 'Select a node in the graph to scroll the editor to it'}</span>
          </div>
        </div>
      )}
      <div className={styles.editorSection}>
        <CopyButton text={pipeline.contents} />
        <ConfigEditor
          value={pipeline.contents}
          configType={pipeline.configType}
          readOnly
          height="100%"
          scrollToLine={scrollTarget?.line}
          scrollTrigger={scrollTarget?.seq}
          className={styles.editor}
        />
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
    height: 'calc(100dvh - 240px)',
    minHeight: 480,
  }),
  graphPanel: css({
    display: 'flex',
    flexDirection: 'column',
    flex: '0 0 35%',
    minHeight: 0,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    overflow: 'hidden',
  }),
  graphCanvas: css({
    flex: 1,
    minHeight: 0,
  }),
  graphHint: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.5, 1),
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    borderTop: `1px solid ${theme.colors.border.weak}`,
    background: theme.colors.background.secondary,
  }),
  editorSection: css({
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minHeight: 0,
  }),
  editor: css({
    flex: 1,
    minHeight: 0,
    '> div': {
      height: '100%',
    },
  }),
  empty: css({
    color: theme.colors.text.secondary,
    fontStyle: 'italic',
  }),
});
