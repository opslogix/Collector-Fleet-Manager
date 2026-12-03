import { AlloyBlock, blockId, collectBlockReferences, parseAlloy } from './alloyParser';

/** Pipeline stage of a component, used to color nodes. */
export enum PipelineStage {
  Collect = 'collect',
  Transform = 'transform',
  Send = 'send',
  Other = 'other',
}

/** Kind of telemetry flowing through an edge / handled by a component. */
export enum SignalKind {
  Metrics = 'metrics',
  Logs = 'logs',
  Traces = 'traces',
  Profiles = 'profiles',
  Targets = 'targets',
  Other = 'other',
}

export const STAGE_LABELS: Record<PipelineStage, string> = {
  [PipelineStage.Collect]: 'Collect',
  [PipelineStage.Transform]: 'Transform & Process',
  [PipelineStage.Send]: 'Send',
  [PipelineStage.Other]: 'Other',
};

export const SIGNAL_LABELS: Record<SignalKind, string> = {
  [SignalKind.Metrics]: 'Metrics',
  [SignalKind.Logs]: 'Logs',
  [SignalKind.Traces]: 'Traces',
  [SignalKind.Profiles]: 'Profiles',
  [SignalKind.Targets]: 'Targets',
  [SignalKind.Other]: 'Other',
};

export interface PipelineNode {
  id: string;
  componentName: string;
  label?: string;
  stage: PipelineStage;
  signals: SignalKind[];
  docsUrl?: string;
  /** `declare` blocks (custom component definitions). */
  isCustomComponent?: boolean;
  startLine: number;
  endLine: number;
}

export interface PipelineEdge {
  id: string;
  source: string;
  target: string;
  signals: SignalKind[];
  attributePath: string;
}

export interface PipelineGraph {
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

const STRUCTURAL_BLOCKS = new Set(['argument', 'export']);

/** Infers the stage from a component name. */
export function inferPipelineStage(componentName: string): PipelineStage {
  const n = componentName;
  if (n === 'declare' || n.startsWith('import.') || n.startsWith('remote.') || n.startsWith('local.file')) {
    return n === 'local.file_match' ? PipelineStage.Collect : PipelineStage.Other;
  }
  if (n.startsWith('prometheus.exporter.') || n.startsWith('otelcol.receiver.')) {
    return PipelineStage.Collect;
  }
  if (
    /(^|\.)(relabel|process|processor|connector|transform|filter)(\.|$)/.test(n) ||
    n.startsWith('otelcol.processor.')
  ) {
    return PipelineStage.Transform;
  }
  if (
    n.startsWith('otelcol.exporter.') ||
    /(^|\.)(write|remote_write)$/.test(n) ||
    n.startsWith('loki.echo') ||
    n === 'otelcol.exporter'
  ) {
    return PipelineStage.Send;
  }
  if (
    n.startsWith('otelcol.receiver.') ||
    n.startsWith('prometheus.exporter.') ||
    /\.source\./.test(n) ||
    /(^|\.)(scrape|receive_http|receiver|ebpf|java)$/.test(n) ||
    n.startsWith('discovery.') ||
    n.startsWith('faro.') ||
    n.startsWith('beyla.')
  ) {
    return PipelineStage.Collect;
  }
  return PipelineStage.Other;
}

const ALL_OTEL: SignalKind[] = [SignalKind.Metrics, SignalKind.Logs, SignalKind.Traces];

/** Infers the signals a component handles from its name. */
export function inferSignalsFromComponentName(componentName: string): SignalKind[] {
  const n = componentName;
  if (n.startsWith('prometheus.exporter.') || n.startsWith('discovery.') || n === 'local.file_match') {
    return [SignalKind.Targets];
  }
  if (n.startsWith('prometheus.') || n.startsWith('mimir.')) {
    return [SignalKind.Metrics];
  }
  if (n.startsWith('loki.')) {
    return [SignalKind.Logs];
  }
  if (n.startsWith('pyroscope.')) {
    return [SignalKind.Profiles];
  }
  if (n.startsWith('tempo.')) {
    return [SignalKind.Traces];
  }
  if (n.startsWith('faro.')) {
    return [SignalKind.Logs, SignalKind.Traces];
  }
  if (n === 'beyla.ebpf') {
    return [SignalKind.Targets, SignalKind.Traces];
  }
  if (n.startsWith('otelcol.')) {
    if (/\.(prometheus|hostmetrics|kafkametrics)$/.test(n)) {
      return [SignalKind.Metrics];
    }
    if (/\.(loki|filelog|syslog)$/.test(n)) {
      return [SignalKind.Logs];
    }
    if (/\.(jaeger|zipkin|tail_sampling|spanmetrics|servicegraph)$/.test(n)) {
      return [SignalKind.Traces];
    }
    if (n.startsWith('otelcol.auth.') || n.startsWith('otelcol.extension.') || n.startsWith('otelcol.storage.')) {
      return [SignalKind.Other];
    }
    return ALL_OTEL;
  }
  return [SignalKind.Other];
}

function dedupeSignals(signals: SignalKind[]): SignalKind[] {
  const unique = Array.from(new Set(signals));
  const meaningful = unique.filter((s) => s !== SignalKind.Other);
  return meaningful.length > 0 ? meaningful : [SignalKind.Other];
}

const SEGMENT_SIGNALS: Array<[string[], SignalKind]> = [
  [['logs', 'log'], SignalKind.Logs],
  [['metrics', 'metric'], SignalKind.Metrics],
  [['traces', 'trace'], SignalKind.Traces],
  [['profiles', 'profile'], SignalKind.Profiles],
  [['targets', 'target'], SignalKind.Targets],
];

/** Attribute names whose referenced value is configuration rather than telemetry. */
const NON_TELEMETRY_LEAVES = new Set(['relabel_rules', 'auth', 'rules']);

/** Infers the signals flowing through an edge created by `attributePath`. */
export function inferEdgeSignals(attributePath: string, targetComponentName?: string): SignalKind[] {
  const segments = attributePath.toLowerCase().split('.').filter(Boolean);
  const leaf = segments[segments.length - 1] ?? '';
  if (NON_TELEMETRY_LEAVES.has(leaf)) {
    return [SignalKind.Other];
  }
  for (const [names, signal] of SEGMENT_SIGNALS) {
    if (segments.some((s) => names.includes(s))) {
      return [signal];
    }
  }
  if (targetComponentName) {
    return dedupeSignals(inferSignalsFromComponentName(targetComponentName).filter((s) => s !== SignalKind.Targets));
  }
  return [SignalKind.Other];
}

/** Attribute leaves that pull data from the referenced component into the current block. */
const INBOUND_LEAVES = new Set(['targets', 'relabel_rules', 'auth', 'rules', 'path_targets']);

export function isInboundReference(attributePath: string): boolean {
  const segments = attributePath.split('.');
  return INBOUND_LEAVES.has(segments[segments.length - 1]);
}

const DOCS_NAMESPACES = new Set([
  'beyla',
  'database_observability',
  'discovery',
  'faro',
  'local',
  'loki',
  'mimir',
  'otelcol',
  'prometheus',
  'pyroscope',
  'remote',
]);

export function componentDocsUrl(componentName: string): string | undefined {
  const ns = componentName.split('.')[0];
  if (!DOCS_NAMESPACES.has(ns) || !componentName.includes('.')) {
    return undefined;
  }
  return `https://grafana.com/docs/alloy/latest/reference/components/${ns}/${componentName}/`;
}

function resolveReference(target: string, ids: Set<string>): string | undefined {
  if (ids.has(target)) {
    return target;
  }
  const parts = target.split('.');
  for (let len = parts.length - 1; len >= 1; len--) {
    const candidate = parts.slice(0, len).join('.');
    if (ids.has(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function collectNestedNames(block: AlloyBlock, out: string[] = []): string[] {
  for (const child of block.children) {
    if (!STRUCTURAL_BLOCKS.has(child.name)) {
      out.push(child.name);
      collectNestedNames(child, out);
    }
  }
  return out;
}

/**
 * Builds a directed component graph from Alloy configuration text.
 * Returns null when nothing could be parsed.
 */
export function buildPipelineGraph(configText: string): PipelineGraph | null {
  if (!configText.trim()) {
    return { nodes: [], edges: [] };
  }
  const doc = parseAlloy(configText);
  if (doc.blocks.length === 0) {
    return doc.errors.length > 0 ? null : { nodes: [], edges: [] };
  }

  const blocks = doc.blocks.filter((b) => !STRUCTURAL_BLOCKS.has(b.name));
  const nodes: PipelineNode[] = [];
  const nodeById = new Map<string, PipelineNode>();
  const customDefs = new Map<string, string>();

  for (const block of blocks) {
    const id = blockId(block);
    if (nodeById.has(id)) {
      continue;
    }
    const isCustomComponent = block.name === 'declare';
    if (isCustomComponent && block.label) {
      customDefs.set(block.label, id);
    }
    const signals = isCustomComponent
      ? collectNestedNames(block).flatMap(inferSignalsFromComponentName)
      : inferSignalsFromComponentName(block.name);
    const node: PipelineNode = {
      id,
      componentName: block.name,
      label: block.label,
      stage: inferPipelineStage(block.name),
      signals: dedupeSignals(signals),
      docsUrl: componentDocsUrl(block.name),
      isCustomComponent,
      startLine: block.startLine,
      endLine: block.endLine,
    };
    nodes.push(node);
    nodeById.set(id, node);
  }

  const ids = new Set(nodeById.keys());
  const edges: PipelineEdge[] = [];
  const edgeIds = new Set<string>();
  const addEdge = (source: string, target: string, signals: SignalKind[], attributePath: string) => {
    const id = `${source}->${target}::${[...signals].sort().join('|')}::${attributePath}`;
    if (edgeIds.has(id)) {
      return;
    }
    edgeIds.add(id);
    edges.push({ id, source, target, signals, attributePath });
  };

  for (const block of blocks) {
    if (block.name === 'declare') {
      continue;
    }
    const ownId = blockId(block);
    for (const ref of collectBlockReferences(block)) {
      const referenced = resolveReference(ref.target, ids);
      if (!referenced || referenced === ownId) {
        continue;
      }
      const inbound = isInboundReference(ref.attributePath);
      const source = inbound ? referenced : ownId;
      const target = inbound ? ownId : referenced;
      const signals = dedupeSignals(inferEdgeSignals(ref.attributePath, nodeById.get(target)?.componentName));
      addEdge(source, target, signals, ref.attributePath);
    }
    const defId = customDefs.get(block.name);
    if (defId) {
      addEdge(defId, ownId, nodeById.get(defId)?.signals ?? [SignalKind.Other], '__instantiation__');
    }
  }

  return { nodes, edges };
}

const STAGE_COLUMN: Record<PipelineStage, number> = {
  [PipelineStage.Collect]: 0,
  [PipelineStage.Transform]: 1,
  [PipelineStage.Send]: 2,
  [PipelineStage.Other]: 0,
};

export interface NodePosition {
  x: number;
  y: number;
}

export interface LayoutOptions {
  nodeWidth: number;
  nodeHeight: number;
  columnGap: number;
  rowGap: number;
}

const DEFAULT_LAYOUT: LayoutOptions = { nodeWidth: 240, nodeHeight: 64, columnGap: 80, rowGap: 24 };

/**
 * Layered left-to-right layout: each node's column is its longest path from a source; nodes without
 * edges are placed by stage. Rows are ordered by the average row of their predecessors.
 */
export function layoutPipelineGraph(
  graph: PipelineGraph,
  options: Partial<LayoutOptions> = {}
): Map<string, NodePosition> {
  const opts = { ...DEFAULT_LAYOUT, ...options };
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const node of graph.nodes) {
    incoming.set(node.id, []);
    outgoing.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (edge.source === edge.target || !incoming.has(edge.target) || !outgoing.has(edge.source)) {
      continue;
    }
    incoming.get(edge.target)!.push(edge.source);
    outgoing.get(edge.source)!.push(edge.target);
  }

  // Longest-path layering with a cycle guard.
  const layer = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    if (layer.has(id)) {
      return layer.get(id)!;
    }
    if (visiting.has(id)) {
      return 0;
    }
    visiting.add(id);
    const preds = incoming.get(id) ?? [];
    const d = preds.length === 0 ? 0 : Math.max(...preds.map((p) => depth(p) + 1));
    visiting.delete(id);
    layer.set(id, d);
    return d;
  };
  for (const node of graph.nodes) {
    const connected = (incoming.get(node.id)?.length ?? 0) + (outgoing.get(node.id)?.length ?? 0) > 0;
    if (connected) {
      depth(node.id);
    } else {
      layer.set(node.id, STAGE_COLUMN[node.stage]);
    }
  }

  const columns = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const l = layer.get(node.id) ?? 0;
    if (!columns.has(l)) {
      columns.set(l, []);
    }
    columns.get(l)!.push(node.id);
  }

  const row = new Map<string, number>();
  const sortedLayers = Array.from(columns.keys()).sort((a, b) => a - b);
  for (const l of sortedLayers) {
    const ids = columns.get(l)!;
    const key = (id: string, index: number) => {
      const preds = (incoming.get(id) ?? []).filter((p) => row.has(p));
      return preds.length > 0 ? preds.reduce((sum, p) => sum + row.get(p)!, 0) / preds.length : index;
    };
    const ordered = ids
      .map((id, index) => ({ id, k: key(id, index), index }))
      .sort((a, b) => a.k - b.k || a.index - b.index);
    ordered.forEach(({ id }, index) => row.set(id, index));
  }

  const maxRows = Math.max(1, ...Array.from(columns.values()).map((c) => c.length));
  const positions = new Map<string, NodePosition>();
  for (const l of sortedLayers) {
    const ids = columns.get(l)!;
    const offset = ((maxRows - ids.length) * (opts.nodeHeight + opts.rowGap)) / 2;
    for (const id of ids) {
      positions.set(id, {
        x: l * (opts.nodeWidth + opts.columnGap),
        y: offset + row.get(id)! * (opts.nodeHeight + opts.rowGap),
      });
    }
  }
  return positions;
}
