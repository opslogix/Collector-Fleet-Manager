import {
  EmbeddedScene,
  PanelBuilders,
  SceneControlsSpacer,
  SceneDataTransformer,
  SceneFlexItem,
  SceneFlexLayout,
  SceneRefreshPicker,
  SceneTimePicker,
  SceneTimeRange,
  SceneVariableSet,
  TextBoxVariable,
  VizPanel,
} from '@grafana/scenes';
import { VariableHide } from '@grafana/schema';

import { alloyLogsSelector, lokiRunner, promRunner, quoteLabelValue } from './common';
import { SceneSearchInput } from './SceneSearchInput';

/** LogQL for a collector's logs; with a line filter (a scene variable by default) when given. */
export function collectorLogsExpr(collectorId: string, lineFilter: string | null = '$lineFilter'): string {
  const selector = `{${alloyLogsSelector(collectorId)}}`;
  return lineFilter === null ? selector : `${selector} |~ \`(?i)${lineFilter}\``;
}

/** Logs tab: the collector's own logs with a case-insensitive line filter. */
export function collectorLogsScene(logsDatasourceUid: string, collectorId: string): EmbeddedScene {
  const logs = PanelBuilders.logs()
    .setTitle('')
    .setData(lokiRunner(logsDatasourceUid, collectorLogsExpr(collectorId)))
    .setOption('showTime', true)
    .setOption('wrapLogMessage', true)
    .setOption('prettifyLogMessage', true)
    .setOption('enableLogDetails', true)
    .setNoValue('This collector produced no logs during the chosen time range.')
    .build();

  return new EmbeddedScene({
    $variables: new SceneVariableSet({
      variables: [new TextBoxVariable({ name: 'lineFilter', value: '', hide: VariableHide.hideVariable })],
    }),
    $timeRange: new SceneTimeRange({ from: 'now-3h', to: 'now' }),
    controls: [
      new SceneSearchInput({ variableName: 'lineFilter' }),
      new SceneControlsSpacer(),
      new SceneRefreshPicker({ isOnCanvas: true }),
      new SceneTimePicker({ isOnCanvas: true }),
    ],
    body: new SceneFlexLayout({
      direction: 'column',
      children: [new SceneFlexItem({ minHeight: 800, body: logs })],
    }),
  });
}

/**
 * Alerts tab: Grafana-managed alert instances labelled with this collector, plus firing
 * data-source alerts (`ALERTS{collector_id=...}`) when a metrics data source is configured.
 */
export function collectorAlertsScene(collectorId: string, metricsDatasourceUid: string | undefined): EmbeddedScene {
  const children: SceneFlexItem[] = [
    new SceneFlexItem({
      minHeight: 300,
      body: new VizPanel({
        pluginId: 'alertlist',
        title: 'Grafana-managed alerts',
        options: {
          viewMode: 'list',
          groupMode: 'default',
          maxItems: 100,
          sortOrder: 1,
          dashboardAlerts: false,
          alertName: '',
          alertInstanceLabelFilter: `{collector_id=${quoteLabelValue(collectorId)}}`,
          groupBy: [],
          stateFilter: { firing: true, pending: true, noData: true, normal: false, error: true, recovering: true },
          showInactiveAlerts: false,
          showInstances: true,
        },
      }),
    }),
  ];

  if (metricsDatasourceUid) {
    const table = PanelBuilders.table()
      .setTitle('Data source alerts')
      .setDescription('Alerts in the firing or pending state, read from the ALERTS series of the metrics data source.')
      .setData(
        new SceneDataTransformer({
          $data: promRunner(metricsDatasourceUid, [
            { expr: `ALERTS{collector_id=${quoteLabelValue(collectorId)}}`, instant: true, format: 'table' },
          ]),
          transformations: [
            { id: 'organize', options: { excludeByName: { Time: true, Value: true, __name__: true } } },
          ],
        })
      )
      .setNoValue('No alerts')
      .build();
    children.push(new SceneFlexItem({ minHeight: 300, body: table }));
  }

  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now' }),
    controls: [new SceneControlsSpacer(), new SceneRefreshPicker({ isOnCanvas: true, refresh: '30s' })],
    body: new SceneFlexLayout({ direction: 'column', children }),
  });
}
