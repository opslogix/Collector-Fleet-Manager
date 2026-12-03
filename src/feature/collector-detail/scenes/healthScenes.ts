import { FieldColorModeId, MappingType, SpecialValueMatch, ThresholdsMode } from '@grafana/data';
import { EmbeddedScene, PanelBuilders, SceneFlexItem } from '@grafana/scenes';
import {
  BarGaugeDisplayMode,
  BigValueColorMode,
  BigValueGraphMode,
  BigValueTextMode,
  VizOrientation,
} from '@grafana/schema';

import { alloyLogsSelector, alloyMetricsSelector, column, dashboardScene, lokiRunner, promRunner, row } from './common';

const fixedColor = (color: string) => ({ mode: FieldColorModeId.Fixed, fixedColor: color });

/** Health › Collector: component health and evaluation performance. */
export function collectorHealthScene(datasourceUid: string, collectorId: string): EmbeddedScene {
  const sel = alloyMetricsSelector(collectorId);
  const prom = (queries: Parameters<typeof promRunner>[1]) => promRunner(datasourceUid, queries);

  const runningComponents = PanelBuilders.stat()
    .setTitle('Components running')
    .setDescription('How many components are currently running, summed over every instance.')
    .setData(prom([{ expr: `sum(alloy_component_controller_running_components{${sel}})`, legendFormat: 'Components' }]))
    .setOption('colorMode', BigValueColorMode.None)
    .setOption('graphMode', BigValueGraphMode.Area)
    .setUnit('none')
    .build();

  const overallHealth = PanelBuilders.stat()
    .setTitle('Healthy component share')
    .setDescription('Fraction of components that report a healthy state.')
    .setData(
      prom([
        {
          expr: `sum(alloy_component_controller_running_components{${sel}, health_type="healthy"}) / sum(alloy_component_controller_running_components{${sel}})`,
          legendFormat: 'Healthy',
        },
      ])
    )
    .setOption('colorMode', BigValueColorMode.Value)
    .setUnit('percentunit')
    .setMin(0)
    .setMax(1)
    .setThresholds({
      mode: ThresholdsMode.Absolute,
      steps: [
        { value: -Infinity, color: 'red' },
        { value: 0.99, color: 'green' },
      ],
    })
    .build();

  const byHealth = PanelBuilders.bargauge()
    .setTitle('Health breakdown')
    .setDescription(
      'Component count per health state over every instance. Healthy means working as intended, Unhealthy means it hit an error, Unknown means it has not started, and Exited means it is no longer running.'
    )
    .setData(
      prom(
        ['healthy', 'unhealthy', 'unknown', 'exited'].map((h) => ({
          expr: `sum(alloy_component_controller_running_components{${sel}, health_type="${h}"}) or vector(0)`,
          legendFormat: h.charAt(0).toUpperCase() + h.slice(1),
          instant: true,
        }))
      )
    )
    .setOption('displayMode', BarGaugeDisplayMode.Gradient)
    .setOption('orientation', VizOrientation.Vertical)
    .setOption('showUnfilled', true)
    .setMin(0)
    .setColor(fixedColor('green'))
    .setOverrides((b) =>
      b
        .matchFieldsWithName('Unhealthy')
        .overrideColor(fixedColor('red'))
        .matchFieldsWithName('Unknown')
        .overrideColor(fixedColor('blue'))
        .matchFieldsWithName('Exited')
        .overrideColor(fixedColor('orange'))
    )
    .build();

  const evaluationRate = PanelBuilders.timeseries()
    .setTitle('Evaluations per second')
    .setDescription('How often components are re-evaluated.')
    .setData(
      prom([
        {
          expr: `sum(rate(alloy_component_evaluation_seconds_count{${sel}}[$__rate_interval]))`,
          legendFormat: 'Evaluations',
        },
      ])
    )
    .setUnit('ops')
    .build();

  const hist = (q: number) =>
    `histogram_quantile(${q}, sum(rate(alloy_component_evaluation_seconds{${sel}}[$__rate_interval]))) or histogram_quantile(${q}, sum by (le) (rate(alloy_component_evaluation_seconds_bucket{${sel}}[$__rate_interval])))`;
  const evaluationTime = PanelBuilders.timeseries()
    .setTitle('Evaluation duration')
    .setDescription('Percentile view of the time a single component evaluation needs.')
    .setData(
      prom([
        { expr: hist(0.99), legendFormat: '99th percentile' },
        { expr: hist(0.5), legendFormat: '50th percentile' },
        {
          expr: `sum(rate(alloy_component_evaluation_seconds_sum{${sel}}[$__rate_interval])) / sum(rate(alloy_component_evaluation_seconds_count{${sel}}[$__rate_interval]))`,
          legendFormat: 'Average',
        },
      ])
    )
    .setUnit('s')
    .build();

  const slowComponents = PanelBuilders.timeseries()
    .setTitle('Time spent on slow evaluations')
    .setDescription('Portion of total evaluation time consumed by components needing more than one minute.')
    .setData(
      prom([
        {
          expr: `sum by (component_path, component_id) (rate(alloy_component_evaluation_slow_seconds{${sel}}[$__rate_interval])) / scalar(sum(rate(alloy_component_evaluation_seconds_sum{${sel}}[$__rate_interval])))`,
          legendFormat: '{{component_path}} {{component_id}}',
        },
      ])
    )
    .setUnit('percentunit')
    .build();

  const heatmap = (title: string, description: string, metric: string) =>
    PanelBuilders.heatmap()
      .setTitle(title)
      .setDescription(description)
      .setData(
        prom([
          {
            expr: `sum(increase(${metric}{${sel}}[$__rate_interval])) or ignoring (le) sum by (le) (increase(${metric}_bucket{${sel}}[$__rate_interval]))`,
            legendFormat: '{{le}}',
            format: 'heatmap',
          },
        ])
      )
      .setOption('calculate', false)
      .setOption('cellGap', 0)
      .setOption('yAxis', { unit: 's' })
      .build();

  return dashboardScene(
    column(
      row(
        {
          body: column(
            new SceneFlexItem({ minHeight: 150, body: runningComponents }),
            new SceneFlexItem({ minHeight: 150, body: overallHealth })
          ),
          minHeight: 300,
        },
        { body: byHealth, minHeight: 300 }
      ),
      row({ body: evaluationRate }, { body: evaluationTime }),
      row(
        { body: slowComponents },
        {
          body: heatmap(
            'Evaluation duration heatmap',
            'Distribution of component evaluation durations over time.',
            'alloy_component_evaluation_seconds'
          ),
        }
      ),
      row({
        body: heatmap(
          'Dependency wait heatmap',
          'Distribution of the delay between a dependency changing and the dependent component being evaluated.',
          'alloy_component_dependencies_wait_seconds'
        ),
      })
    )
  );
}

/** Health › Resources: process CPU, memory, GC, goroutines and network. */
export function resourcesScene(datasourceUid: string, collectorId: string): EmbeddedScene {
  const sel = alloyMetricsSelector(collectorId);
  const prom = (queries: Parameters<typeof promRunner>[1]) => promRunner(datasourceUid, queries);
  const series = (title: string, description: string, expr: string, unit: string) =>
    PanelBuilders.timeseries()
      .setTitle(title)
      .setDescription(description)
      .setData(prom([{ expr, legendFormat: '{{collector_id}}' }]))
      .setUnit(unit)
      .build();

  const metrics = PanelBuilders.stat()
    .setTitle('Metrics')
    .setDescription('Indicates whether any metrics arrived during the chosen time range.')
    .setData(prom([{ expr: `count(alloy_resources_process_cpu_seconds_total{${sel}})`, instant: true }]))
    .setOption('colorMode', BigValueColorMode.Background)
    .setOption('graphMode', BigValueGraphMode.None)
    .setNoValue('No data')
    .setColor(fixedColor('text'))
    .setMappings([
      {
        type: MappingType.SpecialValue,
        options: {
          match: SpecialValueMatch.Null,
          result: { color: 'light-red', index: 0, text: 'Nothing received - review the configuration' },
        },
      },
      {
        type: MappingType.RangeToText,
        options: { from: 0, to: 0, result: { color: 'light-red', index: 1, text: 'Metric collection failing' } },
      },
      {
        type: MappingType.RangeToText,
        options: { from: 1, to: 1000000, result: { color: 'light-green', index: 2, text: 'Receiving metrics' } },
      },
    ])
    .build();

  const latest = PanelBuilders.stat()
    .setTitle('Last metric timestamp')
    .setDescription('When this collector most recently delivered metrics.')
    .setData(
      prom([{ expr: `max(timestamp(alloy_resources_process_cpu_seconds_total{${sel}})) * 1000`, instant: true }])
    )
    .setUnit('dateTimeFromNow')
    .setOption('colorMode', BigValueColorMode.Background)
    .setOption('graphMode', BigValueGraphMode.None)
    .setOption('textMode', BigValueTextMode.Value)
    .setColor(fixedColor('text'))
    .setNoValue('No data')
    .build();

  return dashboardScene(
    column(
      row({ body: metrics, minHeight: 80 }, { body: latest, minHeight: 80 }),
      row(
        {
          body: series(
            'CPU usage',
            'Alloy process CPU time, where 100% equals one full core.',
            `rate(alloy_resources_process_cpu_seconds_total{${sel}}[$__rate_interval])`,
            'percentunit'
          ),
        },
        {
          body: series(
            'Memory (RSS)',
            'Resident set size of the Alloy process.',
            `alloy_resources_process_resident_memory_bytes{${sel}}`,
            'decbytes'
          ),
        }
      ),
      row(
        {
          body: series(
            'Garbage collections',
            'Garbage collection cycles per second in the Alloy process.',
            `rate(go_gc_duration_seconds_count{${sel}}[$__rate_interval])`,
            'ops'
          ),
        },
        {
          body: series('Goroutines', 'Count of live goroutines.', `go_goroutines{${sel}}`, 'none'),
        }
      ),
      row(
        {
          body: series(
            'Memory (heap inuse)',
            'In-use heap bytes reported by the Go runtime of the Alloy process.',
            `go_memstats_heap_inuse_bytes{${sel}}`,
            'decbytes'
          ),
        },
        {
          body: series(
            'Network inbound',
            'Bytes per second coming in on all of the host’s network interfaces.',
            `rate(alloy_resources_machine_rx_bytes_total{${sel}}[$__rate_interval])`,
            'Bps'
          ),
        }
      ),
      row({
        body: series(
          'Network outbound',
          'Bytes per second going out on all of the host’s network interfaces.',
          `rate(alloy_resources_machine_tx_bytes_total{${sel}}[$__rate_interval])`,
          'Bps'
        ),
      })
    )
  );
}

const REMOTE_CONFIG_ERROR_LINE_FORMAT =
  'line_format `{{ with (or .node .component_id) }}pipeline={{ . }} {{ end }}error={{ or .msg .err .error "unknown" }}{{ if and .msg (or .err .error) }}: {{ or .err .error }}{{ end }}`';

/** Health › Remote Configuration: load status, success ratio and recent remotecfg errors. */
export function remoteConfigScene(
  datasourceUid: string,
  collectorId: string,
  logsDatasourceUid: string | undefined
): EmbeddedScene {
  const sel = alloyMetricsSelector(collectorId);
  const lastStatus = PanelBuilders.stat()
    .setTitle('Latest config load')
    .setDescription('Result of the newest remote configuration load attempt.')
    .setData(
      promRunner(datasourceUid, [
        { expr: `last_over_time(remotecfg_last_load_successful{${sel}}[$__range])`, instant: true },
      ])
    )
    .setOption('colorMode', BigValueColorMode.Value)
    .setOption('graphMode', BigValueGraphMode.None)
    .setMin(0)
    .setMax(1)
    .setNoValue('No data')
    .setMappings([
      {
        type: MappingType.ValueToText,
        options: {
          '0': { text: 'Failed', color: 'red', index: 0 },
          '1': { text: 'Success', color: 'green', index: 1 },
        },
      },
    ])
    .setThresholds({
      mode: ThresholdsMode.Absolute,
      steps: [
        { value: -Infinity, color: 'red' },
        { value: 1, color: 'green' },
      ],
    })
    .build();

  const ratio = PanelBuilders.timeseries()
    .setTitle('Config load success rate')
    .setDescription('Share of remote configuration loads that succeeded, over time.')
    .setData(
      promRunner(datasourceUid, [
        {
          expr: `avg_over_time(remotecfg_last_load_successful{${sel}}[$__rate_interval])`,
          legendFormat: 'Success ratio',
        },
      ])
    )
    .setUnit('percentunit')
    .setMin(0)
    .setMax(1)
    .build();

  const rows = [row({ body: lastStatus, minHeight: 150 }), row({ body: ratio })];
  if (logsDatasourceUid) {
    const errorLogs = PanelBuilders.logs()
      .setTitle('Remote config errors')
      .setDescription('Errors the collector logged recently while handling remote configuration.')
      .setData(
        lokiRunner(
          logsDatasourceUid,
          `{${alloyLogsSelector(collectorId)}} | logfmt | service="remotecfg" or controller_id="remotecfg" | level="error" | ${REMOTE_CONFIG_ERROR_LINE_FORMAT}`
        )
      )
      .setNoValue('No data')
      .setOption('showTime', true)
      .build();
    rows.push(row({ body: errorLogs, minHeight: 500 }));
  }
  return dashboardScene(column(...rows));
}

/** Health › Prometheus Components: scrape and remote_write health. */
export function prometheusComponentsScene(datasourceUid: string, collectorId: string): EmbeddedScene {
  const sel = alloyMetricsSelector(collectorId);
  const byComponent = '{{component_path}} {{component_id}}';
  const ts = (title: string, description: string, unit: string, queries: Parameters<typeof promRunner>[1]) =>
    PanelBuilders.timeseries()
      .setTitle(title)
      .setDescription(description)
      .setData(promRunner(datasourceUid, queries))
      .setUnit(unit)
      .build();
  const rate = (metric: string) => `rate(${metric}{${sel}}[$__rate_interval])`;

  return dashboardScene(
    column(
      row(
        {
          body: ts('Scrape success rate', 'Share of scrape attempts that succeeded.', 'percentunit', [
            { expr: `sum(up{${sel}}) / count(up{${sel}})`, legendFormat: 'Scrape success %' },
          ]),
        },
        {
          body: ts('Scrape duration', 'How long successful scrapes took.', 's', [
            { expr: `quantile(0.99, scrape_duration_seconds{${sel}})`, legendFormat: 'p99' },
            { expr: `quantile(0.95, scrape_duration_seconds{${sel}})`, legendFormat: 'p95' },
            { expr: `quantile(0.50, scrape_duration_seconds{${sel}})`, legendFormat: 'p50' },
          ]),
        }
      ),
      row(
        {
          body: ts('Remote write success', 'Share of samples delivered without error.', 'percentunit', [
            {
              expr: `1 - (sum(${rate('prometheus_remote_storage_samples_failed_total')}) / sum(${rate('prometheus_remote_storage_samples_total')}))`,
              legendFormat: 'Send success %',
            },
          ]),
        },
        {
          body: ts('Write latency', 'Time taken to push batches to the remote endpoint.', 's', [
            {
              expr: `histogram_quantile(0.99, sum by (le) (${rate('prometheus_remote_storage_sent_batch_duration_seconds_bucket')}))`,
              legendFormat: '99th percentile',
            },
            {
              expr: `histogram_quantile(0.50, sum by (le) (${rate('prometheus_remote_storage_sent_batch_duration_seconds_bucket')}))`,
              legendFormat: '50th percentile',
            },
            {
              expr: `sum(${rate('prometheus_remote_storage_sent_batch_duration_seconds_sum')}) / sum(${rate('prometheus_remote_storage_sent_batch_duration_seconds_count')})`,
              legendFormat: 'Average',
            },
          ]),
        }
      ),
      row(
        {
          body: ts('WAL delay', 'Lag between the newest sample in the WAL and the newest sample sent.', 's', [
            {
              expr: `sum by (component_path, component_id) (prometheus_remote_storage_highest_timestamp_in_seconds{${sel}} - ignoring(url, remote_name) group_right(instance) prometheus_remote_storage_queue_highest_sent_timestamp_seconds{${sel}})`,
              legendFormat: byComponent,
            },
          ]),
        },
        {
          body: ts('Write throughput', 'Bytes per second pushed to the remote endpoint.', 'Bps', [
            {
              expr: `sum without (remote_name, url) (${rate('prometheus_remote_storage_bytes_total')} + ${rate('prometheus_remote_storage_metadata_bytes_total')})`,
              legendFormat: byComponent,
            },
          ]),
        }
      ),
      row(
        {
          body: ts('Shards', 'Parallel sending shards in use.', 'none', [
            {
              expr: `sum without (remote_name, url) (prometheus_remote_storage_shards{${sel}})`,
              legendFormat: byComponent,
            },
            { expr: `min(prometheus_remote_storage_shards_min{${sel}})`, legendFormat: 'Minimum' },
            { expr: `max(prometheus_remote_storage_shards_max{${sel}})`, legendFormat: 'Maximum' },
          ]),
        },
        {
          body: ts('Sent samples / second', 'Samples pushed to the remote endpoint per second.', 'cps', [
            {
              expr: `sum without (url, remote_name) (${rate('prometheus_remote_storage_samples_total')})`,
              legendFormat: byComponent,
            },
          ]),
        }
      ),
      row(
        {
          body: ts('Failed samples / second', 'Samples per second that could not be delivered.', 'cps', [
            {
              expr: `sum without (url, remote_name) (${rate('prometheus_remote_storage_samples_failed_total')})`,
              legendFormat: byComponent,
            },
          ]),
        },
        {
          body: ts('Retried samples / second', 'Samples per second sent again after a retryable failure.', 'cps', [
            {
              expr: `sum without (url, remote_name) (${rate('prometheus_remote_storage_samples_retried_total')})`,
              legendFormat: byComponent,
            },
          ]),
        }
      ),
      row(
        {
          body: ts('Active series (total)', 'Sum of active series over every component.', 'short', [
            { expr: `sum(prometheus_remote_write_wal_storage_active_series{${sel}})`, legendFormat: 'Series' },
          ]),
        },
        {
          body: ts('Active series per component', 'Active series count for each component.', 'short', [
            {
              expr: `sum by (component_path, component_id) (prometheus_remote_write_wal_storage_active_series{${sel}})`,
              legendFormat: byComponent,
            },
          ]),
        }
      )
    )
  );
}

/** Health › Cluster Node: clustering state of this collector. */
export function clusterNodeScene(datasourceUid: string, collectorId: string): EmbeddedScene {
  const sel = alloyMetricsSelector(collectorId);
  const ts = (title: string, description: string, unit: string, queries: Parameters<typeof promRunner>[1]) =>
    PanelBuilders.timeseries()
      .setTitle(title)
      .setDescription(description)
      .setData(promRunner(datasourceUid, queries))
      .setUnit(unit)
      .build();
  const rate = (metric: string) => `rate(${metric}{${sel}}[$__rate_interval])`;
  const successRate = (prefix: string) => [
    {
      expr: `1 - (${rate(`${prefix}_tx_packets_failed_total`)} / ${rate(`${prefix}_tx_packets_total`)})`,
      legendFormat: 'Tx success %',
    },
    {
      expr: `1 - (${rate(`${prefix}_rx_packets_failed_total`)} / ${rate(`${prefix}_rx_packets_total`)})`,
      legendFormat: 'Rx success %',
    },
  ];

  const nodeInfo = PanelBuilders.stat()
    .setTitle('Node Info')
    .setDescription(
      'Details for this node in the cluster: Lamport time, observers, gossip health score and protocol version.'
    )
    .setData(
      promRunner(datasourceUid, [
        { expr: `sum(cluster_node_lamport_time{${sel}})`, legendFormat: 'Lamport clock time', instant: true },
        { expr: `sum(cluster_node_update_observers{${sel}})`, legendFormat: 'Internal observers', instant: true },
        { expr: `sum(cluster_node_gossip_health_score{${sel}})`, legendFormat: 'Gossip health score', instant: true },
        {
          expr: `sum(cluster_node_gossip_proto_version{${sel}})`,
          legendFormat: 'Gossip protocol version',
          instant: true,
        },
      ])
    )
    .setOption('textMode', BigValueTextMode.ValueAndName)
    .setOption('colorMode', BigValueColorMode.None)
    .setOption('graphMode', BigValueGraphMode.None)
    .setNoValue('No data')
    .build();

  const knownPeers = PanelBuilders.stat()
    .setTitle('Known peers')
    .setDescription('Peers this node currently knows about.')
    .setData(promRunner(datasourceUid, [{ expr: `sum(cluster_node_peers{${sel}})`, legendFormat: 'Peers' }]))
    .setUnit('suffix: peers')
    .setNoValue('No data')
    .build();

  return dashboardScene(
    column(
      row(
        { body: nodeInfo },
        {
          body: ts('Gossip ops/s', 'Incoming gossip messages per second, split by event type.', 'ops', [
            { expr: rate('cluster_node_gossip_received_events_total'), legendFormat: '{{event}}' },
          ]),
        }
      ),
      row(
        { body: knownPeers },
        {
          body: ts('Peers by state', 'Peer count per state: participant, terminating or viewer.', 'suffix: nodes', [
            { expr: `cluster_node_peers{${sel}}`, legendFormat: '{{state}}' },
          ]),
        }
      ),
      row(
        {
          body: ts('Transport bandwidth', 'Transport traffic: received bytes above zero, sent bytes below.', 'Bps', [
            { expr: rate('cluster_transport_rx_bytes_total'), legendFormat: 'rx' },
            { expr: `-1 * ${rate('cluster_transport_tx_bytes_total')}`, legendFormat: 'tx' },
          ]),
        },
        {
          body: ts(
            'Packet writes succeeded',
            'Share of packet writes that succeeded.',
            'percentunit',
            successRate('cluster_transport')
          ),
        }
      ),
      row(
        {
          body: ts('Pending packet queue', 'Packets queued for sending or processing.', 'none', [
            { expr: `cluster_transport_tx_packet_queue_length{${sel}}`, legendFormat: 'tx queue' },
            { expr: `cluster_transport_rx_packet_queue_length{${sel}}`, legendFormat: 'rx queue' },
          ]),
        },
        {
          body: ts('Stream bandwidth', 'Stream traffic: received bytes above zero, sent bytes below.', 'Bps', [
            { expr: rate('cluster_transport_stream_rx_bytes_total'), legendFormat: 'rx' },
            { expr: `-1 * ${rate('cluster_transport_stream_tx_bytes_total')}`, legendFormat: 'tx' },
          ]),
        }
      ),
      row(
        {
          body: ts(
            'Stream writes succeeded',
            'Share of stream writes that succeeded.',
            'percentunit',
            successRate('cluster_transport_stream')
          ),
        },
        {
          body: ts('Open transport streams', 'Transport streams currently open.', 'none', [
            { expr: `cluster_transport_streams{${sel}}`, legendFormat: 'Open streams' },
          ]),
        }
      )
    )
  );
}
