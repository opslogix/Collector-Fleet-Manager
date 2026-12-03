import '@xyflow/react/dist/style.css';

import { css } from '@emotion/css';
import {
  Background,
  Controls,
  Edge,
  Handle,
  MarkerType,
  Node,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import React, { memo, useEffect, useMemo, useState } from 'react';

import { GrafanaTheme2, IconName } from '@grafana/data';
import { Icon, TextLink, Tooltip, useStyles2, useTheme2 } from '@grafana/ui';

import {
  layoutPipelineGraph,
  PipelineGraph,
  PipelineNode,
  PipelineStage,
  SIGNAL_LABELS,
  SignalKind,
  STAGE_LABELS,
} from '../../utils/pipelineGraph';

const NODE_WIDTH = 230;
const NODE_HEIGHT = 62;

const STAGE_ICONS: Record<PipelineStage, IconName> = {
  [PipelineStage.Collect]: 'import',
  [PipelineStage.Transform]: 'process',
  [PipelineStage.Send]: 'cloud-upload',
  [PipelineStage.Other]: 'cube',
};

const STAGE_COLOR_NAMES: Record<PipelineStage, string> = {
  [PipelineStage.Collect]: 'blue',
  [PipelineStage.Transform]: 'purple',
  [PipelineStage.Send]: 'green',
  [PipelineStage.Other]: 'text',
};

const SIGNAL_COLOR_NAMES: Record<SignalKind, string> = {
  [SignalKind.Metrics]: 'orange',
  [SignalKind.Logs]: 'green',
  [SignalKind.Traces]: 'blue',
  [SignalKind.Profiles]: 'purple',
  [SignalKind.Targets]: 'dark-yellow',
  [SignalKind.Other]: 'text',
};

function colorFor(theme: GrafanaTheme2, name: string): string {
  return name === 'text' ? theme.colors.text.secondary : theme.visualization.getColorByName(name);
}

function usePrefersReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return;
    }
    const mql = window.matchMedia(query);
    const onChange = () => setReduced(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

type ComponentNodeData = { node: PipelineNode; clickable: boolean };
type ComponentFlowNode = Node<ComponentNodeData, 'component'>;

const ComponentNode = memo(function ComponentNode({ data }: NodeProps<ComponentFlowNode>) {
  const styles = useStyles2(getNodeStyles);
  const theme = useTheme2();
  const { node, clickable } = data;
  const stageColor = colorFor(theme, STAGE_COLOR_NAMES[node.stage]);
  const tooltip = (
    <div className={styles.tooltip}>
      <div className={styles.tooltipTitle}>{node.id}</div>
      <div>Stage: {STAGE_LABELS[node.stage]}</div>
      <div>Signals: {node.signals.map((s) => SIGNAL_LABELS[s]).join(', ')}</div>
      {node.docsUrl && (
        <TextLink href={node.docsUrl} external inline={false}>
          Reference docs
        </TextLink>
      )}
      {clickable && <div className={styles.tooltipHint}>Select to scroll the editor here</div>}
    </div>
  );
  return (
    <Tooltip content={tooltip} interactive placement="top">
      <div
        className={styles.card}
        style={{ borderLeftColor: stageColor, cursor: clickable ? 'pointer' : 'default' }}
        data-testid={`pipeline-graph-node-${node.id}`}
      >
        <Handle type="target" position={Position.Left} className={styles.handle} isConnectable={false} />
        <Icon name={STAGE_ICONS[node.stage]} style={{ color: stageColor }} className={styles.icon} />
        <div className={styles.text}>
          <div className={styles.name}>{node.isCustomComponent ? `declare` : node.componentName}</div>
          <div className={styles.label}>{node.label ?? ' '}</div>
        </div>
        <div className={styles.signals}>
          {node.signals.map((s) => (
            <span
              key={s}
              className={styles.signalDot}
              style={{ background: colorFor(theme, SIGNAL_COLOR_NAMES[s]) }}
              aria-label={SIGNAL_LABELS[s]}
            />
          ))}
        </div>
        <Handle type="source" position={Position.Right} className={styles.handle} isConnectable={false} />
      </div>
    </Tooltip>
  );
});

const nodeTypes = { component: ComponentNode };

interface PipelineGraphViewProps {
  graph: PipelineGraph;
  onNodeClick?: (nodeId: string) => void;
  /** Hide the legend (it is rendered by default). */
  hideLegend?: boolean;
}

function PipelineGraphFlow({ graph, onNodeClick, hideLegend }: PipelineGraphViewProps) {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  const reducedMotion = usePrefersReducedMotion();

  const { nodes, edges } = useMemo(() => {
    const positions = layoutPipelineGraph(graph, { nodeWidth: NODE_WIDTH, nodeHeight: NODE_HEIGHT });
    const flowNodes: ComponentFlowNode[] = graph.nodes.map((n) => ({
      id: n.id,
      type: 'component',
      position: positions.get(n.id) ?? { x: 0, y: 0 },
      data: { node: n, clickable: !!onNodeClick },
      draggable: false,
      connectable: false,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    }));
    const flowEdges: Edge[] = graph.edges.map((e) => {
      const color = colorFor(theme, SIGNAL_COLOR_NAMES[e.signals[0] ?? SignalKind.Other]);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        animated: !reducedMotion,
        style: { stroke: color, strokeWidth: 2 },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 },
        ariaLabel: `${e.source} to ${e.target}: ${e.signals.map((s) => SIGNAL_LABELS[s]).join(', ')}`,
      };
    });
    return { nodes: flowNodes, edges: flowEdges };
  }, [graph, onNodeClick, theme, reducedMotion]);

  return (
    <div className={styles.container}>
      <div className={styles.canvas}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          colorMode={theme.isDark ? 'dark' : 'light'}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1.2 }}
          minZoom={0.2}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={!!onNodeClick}
          onNodeClick={onNodeClick ? (_e, n) => onNodeClick(n.id) : undefined}
          proOptions={{ hideAttribution: false }}
        >
          <Background gap={16} size={1} color={theme.colors.border.weak} />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      </div>
      {!hideLegend && <GraphLegend />}
    </div>
  );
}

export function GraphLegend() {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  return (
    <div className={styles.legend} aria-label="Graph legend">
      <div className={styles.legendGroup}>
        <span className={styles.legendTitle}>Stages:</span>
        {Object.values(PipelineStage).map((stage) => (
          <span key={stage} className={styles.legendItem}>
            <Icon name={STAGE_ICONS[stage]} size="sm" style={{ color: colorFor(theme, STAGE_COLOR_NAMES[stage]) }} />
            {STAGE_LABELS[stage]}
          </span>
        ))}
      </div>
      <div className={styles.legendGroup}>
        <span className={styles.legendTitle}>Signals:</span>
        {Object.values(SignalKind).map((signal) => (
          <span key={signal} className={styles.legendItem}>
            <span className={styles.legendLine} style={{ background: colorFor(theme, SIGNAL_COLOR_NAMES[signal]) }} />
            {SIGNAL_LABELS[signal]}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function PipelineGraphView(props: PipelineGraphViewProps) {
  return (
    <ReactFlowProvider>
      <PipelineGraphFlow {...props} />
    </ReactFlowProvider>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
  }),
  canvas: css({
    flex: 1,
    minHeight: 200,
    '.react-flow': {
      '--xy-background-color': theme.colors.background.primary,
      '--xy-controls-button-background-color': theme.colors.background.secondary,
      '--xy-controls-button-color': theme.colors.text.primary,
      '--xy-controls-button-border-color': theme.colors.border.weak,
    },
    '.react-flow__node': {
      cursor: 'default',
    },
  }),
  legend: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1, 3),
    padding: theme.spacing(1),
    borderTop: `1px solid ${theme.colors.border.weak}`,
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
  }),
  legendGroup: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: theme.spacing(1.5),
  }),
  legendTitle: css({
    fontWeight: theme.typography.fontWeightMedium,
    color: theme.colors.text.primary,
  }),
  legendItem: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  }),
  legendLine: css({
    display: 'inline-block',
    width: 16,
    height: 3,
    borderRadius: 2,
  }),
});

const getNodeStyles = (theme: GrafanaTheme2) => ({
  card: css({
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 1),
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.medium}`,
    borderLeftWidth: 4,
    borderRadius: theme.shape.radius.default,
    boxShadow: theme.shadows.z1,
    color: theme.colors.text.primary,
    '&:hover': {
      background: theme.colors.action.hover,
    },
  }),
  icon: css({
    flexShrink: 0,
  }),
  text: css({
    flex: 1,
    minWidth: 0,
  }),
  name: css({
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  label: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  signals: css({
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
    flexShrink: 0,
  }),
  signalDot: css({
    width: 8,
    height: 8,
    borderRadius: '50%',
  }),
  handle: css({
    opacity: 0,
    width: 1,
    height: 1,
    minWidth: 0,
    minHeight: 0,
    border: 'none',
  }),
  tooltip: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
  }),
  tooltipTitle: css({
    fontWeight: theme.typography.fontWeightMedium,
  }),
  tooltipHint: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
