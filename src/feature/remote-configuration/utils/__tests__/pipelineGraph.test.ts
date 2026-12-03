import { findBlockPositions, parseAlloy } from '../alloyParser';
import {
  buildPipelineGraph,
  inferPipelineStage,
  layoutPipelineGraph,
  PipelineStage,
  SignalKind,
} from '../pipelineGraph';
import { CONFIGURATION_TEMPLATES } from '../../templates/catalog';
import { ConfigType } from '../../../../gen/pipeline/v2/pipeline_pb';

const CONFIG = `// node metrics
prometheus.exporter.unix "node" { }

discovery.relabel "node" {
  targets = prometheus.exporter.unix.node.targets
  rule {
    target_label = "instance"
    replacement  = constants.hostname
  }
}

prometheus.scrape "node" {
  targets    = discovery.relabel.node.output
  forward_to = [
    prometheus.remote_write.default.receiver,
  ]
}

prometheus.remote_write "default" {
  endpoint {
    url = "http://prometheus:9090/api/v1/write"
    basic_auth {
      password = sys.env("TOKEN")
    }
  }
}

otelcol.receiver.otlp "default" {
  output {
    traces = [otelcol.exporter.otlp.tempo.input]
  }
}

otelcol.exporter.otlp "tempo" {
  client {
    endpoint = "tempo:4317"
  }
}
`;

describe('alloy parser', () => {
  it('extracts blocks with labels and line ranges', () => {
    const doc = parseAlloy(CONFIG);
    expect(doc.errors).toEqual([]);
    expect(doc.blocks.map((b) => [b.name, b.label])).toEqual([
      ['prometheus.exporter.unix', 'node'],
      ['discovery.relabel', 'node'],
      ['prometheus.scrape', 'node'],
      ['prometheus.remote_write', 'default'],
      ['otelcol.receiver.otlp', 'default'],
      ['otelcol.exporter.otlp', 'tempo'],
    ]);
    const positions = findBlockPositions(CONFIG);
    expect(positions.get('prometheus.exporter.unix.node')).toEqual({ startLine: 2, endLine: 2 });
    expect(positions.get('prometheus.scrape.node')).toEqual({ startLine: 12, endLine: 17 });
  });

  it('ignores references inside strings, comments and function calls', () => {
    const doc = parseAlloy(`a.b "x" {\n  // forward_to = [c.d.e]\n  v = "c.d.e"\n  w = sys.env("X")\n}`);
    expect(doc.blocks[0].references).toEqual([]);
  });

  it('is tolerant to broken input', () => {
    const doc = parseAlloy('prometheus.scrape "x" {\n  targets = [');
    expect(doc.errors.length).toBeGreaterThan(0);
    expect(doc.blocks).toHaveLength(1);
  });
});

describe('buildPipelineGraph', () => {
  it('builds nodes with stages and signals', () => {
    const graph = buildPipelineGraph(CONFIG)!;
    const byId = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
    expect(byId['prometheus.exporter.unix.node'].stage).toBe(PipelineStage.Collect);
    expect(byId['discovery.relabel.node'].stage).toBe(PipelineStage.Transform);
    expect(byId['prometheus.remote_write.default'].stage).toBe(PipelineStage.Send);
    expect(byId['otelcol.exporter.otlp.tempo'].stage).toBe(PipelineStage.Send);
    expect(byId['prometheus.scrape.node'].signals).toEqual([SignalKind.Metrics]);
    expect(byId['prometheus.exporter.unix.node'].docsUrl).toContain('/prometheus/prometheus.exporter.unix/');
  });

  it('resolves references into directed, typed edges', () => {
    const graph = buildPipelineGraph(CONFIG)!;
    const edges = graph.edges.map((e) => [e.source, e.target, e.signals]);
    expect(edges).toEqual(
      expect.arrayContaining([
        ['prometheus.exporter.unix.node', 'discovery.relabel.node', [SignalKind.Targets]],
        ['discovery.relabel.node', 'prometheus.scrape.node', [SignalKind.Targets]],
        ['prometheus.scrape.node', 'prometheus.remote_write.default', [SignalKind.Metrics]],
        ['otelcol.receiver.otlp.default', 'otelcol.exporter.otlp.tempo', [SignalKind.Traces]],
      ])
    );
    expect(graph.edges).toHaveLength(4);
  });

  it('links custom components to their instances', () => {
    const graph = buildPipelineGraph(
      `declare "mod" {\n  loki.write "x" {\n    endpoint { url = "u" }\n  }\n}\nmod "a" { }\n`
    )!;
    expect(graph.nodes.find((n) => n.id === 'declare.mod')?.signals).toEqual([SignalKind.Logs]);
    expect(graph.edges.map((e) => [e.source, e.target])).toEqual([['declare.mod', 'mod.a']]);
  });

  it('returns an empty graph for empty input', () => {
    expect(buildPipelineGraph('   ')).toEqual({ nodes: [], edges: [] });
  });

  it('lays out nodes left to right along the data flow', () => {
    const graph = buildPipelineGraph(CONFIG)!;
    const pos = layoutPipelineGraph(graph);
    expect(pos.get('prometheus.exporter.unix.node')!.x).toBeLessThan(pos.get('discovery.relabel.node')!.x);
    expect(pos.get('discovery.relabel.node')!.x).toBeLessThan(pos.get('prometheus.scrape.node')!.x);
    expect(pos.get('prometheus.scrape.node')!.x).toBeLessThan(pos.get('prometheus.remote_write.default')!.x);
  });

  it('stage inference handles common components', () => {
    expect(inferPipelineStage('loki.source.journal')).toBe(PipelineStage.Collect);
    expect(inferPipelineStage('prometheus.exporter.process')).toBe(PipelineStage.Collect);
    expect(inferPipelineStage('loki.process')).toBe(PipelineStage.Transform);
    expect(inferPipelineStage('otelcol.processor.batch')).toBe(PipelineStage.Transform);
    expect(inferPipelineStage('loki.write')).toBe(PipelineStage.Send);
    expect(inferPipelineStage('remote.http')).toBe(PipelineStage.Other);
  });

  it.each(CONFIGURATION_TEMPLATES.filter((t) => t.configType === ConfigType.ALLOY).map((t) => [t.id, t]))(
    'template %s parses into a connected graph',
    (_id, template) => {
      const doc = parseAlloy(template.contents);
      expect(doc.errors).toEqual([]);
      const graph = buildPipelineGraph(template.contents)!;
      expect(graph.nodes.length).toBeGreaterThan(1);
      // Every node takes part in at least one edge.
      const connected = new Set(graph.edges.flatMap((e) => [e.source, e.target]));
      expect(graph.nodes.filter((n) => !connected.has(n.id)).map((n) => n.id)).toEqual([]);
    }
  );
});
