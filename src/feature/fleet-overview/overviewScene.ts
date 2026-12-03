import {
  DataLink,
  dateTime,
  FieldColorModeId,
  FieldType,
  LoadingState,
  toDataFrame,
  type DataFrame,
} from '@grafana/data';
import { locationService } from '@grafana/runtime';
import {
  EmbeddedScene,
  PanelBuilders,
  SceneDataNode,
  SceneFlexItem,
  SceneFlexLayout,
  SceneTimeRange,
} from '@grafana/scenes';
import {
  BigValueColorMode,
  BigValueGraphMode,
  BigValueJustifyMode,
  BigValueTextMode,
  LegendDisplayMode,
} from '@grafana/schema';

import { FLEET_INVENTORY_URL } from '../../constants';
import { FleetOverviewData } from './overviewData';
import { TitleScene } from './TitleScene';
import { UsagePanel, usageColor } from './UsagePanel';

/** Query parameter the inventory reads its status filter from. */
export const STATUS_FILTER_PARAM = 'status';

const STAT_COLOR = '#6C5DD3';

function staticData(frame: DataFrame) {
  return new SceneDataNode({
    data: {
      state: LoadingState.Done,
      series: [frame],
      timeRange: { from: dateTime(), to: dateTime(), raw: { from: 'now-1h', to: 'now' } },
    },
  });
}

function statPanel(title: string, value: number) {
  return PanelBuilders.stat()
    .setHoverHeader(true)
    .setData(
      staticData(
        toDataFrame({
          name: title,
          fields: [{ name: title, type: FieldType.number, values: [value], config: { displayName: title } }],
        })
      )
    )
    .setOption('colorMode', BigValueColorMode.Background)
    .setOption('graphMode', BigValueGraphMode.None)
    .setOption('textMode', BigValueTextMode.ValueAndName)
    .setOption('justifyMode', BigValueJustifyMode.Center)
    .setOption('wideLayout', false)
    .setOption('text', { titleSize: 14, valueSize: 30 })
    .setColor({ mode: FieldColorModeId.Fixed, fixedColor: STAT_COLOR })
    .build();
}

function drilldown(status: string): DataLink {
  const url = `${FLEET_INVENTORY_URL}?${new URLSearchParams({ [STATUS_FILTER_PARAM]: status })}`;
  return {
    title: `Open the inventory filtered to ${status}`,
    url,
    onClick: (event) => {
      event.e?.preventDefault();
      locationService.push(url);
    },
  };
}

function healthFrame(d: FleetOverviewData) {
  const slice = (name: string, value: number, color: string, status: string) => ({
    name,
    type: FieldType.number,
    values: [value],
    config: { color: { mode: FieldColorModeId.Fixed, fixedColor: color }, links: [drilldown(status)] },
  });
  return toDataFrame({
    name: 'Health',
    fields: [
      slice('Healthy', d.health.healthy, 'green', 'healthy'),
      slice('Warning', d.health.warning, 'orange', 'warning'),
      slice('Error', d.health.error, 'red', 'error'),
      slice('Offline', d.health.offline, 'text', 'inactive'),
    ],
  });
}

function categoryFrame(name: string, label: string, rows: Array<[string, number]>) {
  return toDataFrame({
    name,
    fields: [
      { name: label, type: FieldType.string, values: rows.map((r) => r[0]) },
      {
        name: 'Count',
        type: FieldType.number,
        values: rows.map((r) => r[1]),
        config: { color: { mode: FieldColorModeId.Fixed, fixedColor: 'blue' } },
      },
    ],
  });
}

function versionsFrame(d: FleetOverviewData) {
  return toDataFrame({
    name: 'Versions',
    fields: [
      {
        name: 'Version',
        type: FieldType.string,
        values: d.versions.map((v) => v.version),
        config: { custom: { minWidth: 180 } },
      },
      {
        name: 'Count',
        type: FieldType.number,
        values: d.versions.map((v) => v.count),
        config: { custom: { width: 70 } },
      },
      {
        name: 'Percentage',
        type: FieldType.string,
        values: d.versions.map((v) => `(${v.percentage}%)`),
        config: { custom: { width: 100 } },
      },
    ],
  });
}

export function createFleetOverviewScene(d: FleetOverviewData): EmbeddedScene {
  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now' }),
    body: new SceneFlexLayout({
      direction: 'column',
      children: [
        new SceneFlexItem({ body: new TitleScene({ title: 'Fleet health at a glance' }) }),
        new SceneFlexLayout({
          direction: 'row',
          children: [
            new SceneFlexItem({
              width: 280,
              body: PanelBuilders.piechart()
                .setTitle('Health breakdown')
                .setData(staticData(healthFrame(d)))
                .setOption('pieType', 'donut' as never)
                .setOption('reduceOptions', { calcs: ['lastNotNull'], values: false, fields: '' })
                .setOption('legend', {
                  showLegend: true,
                  displayMode: LegendDisplayMode.List,
                  placement: 'bottom',
                  calcs: [],
                  values: [],
                })
                .build(),
            }),
            new SceneFlexItem({
              body: new SceneFlexLayout({
                direction: 'column',
                children: [
                  new SceneFlexLayout({
                    direction: 'row',
                    minHeight: 150,
                    children: [
                      new SceneFlexItem({ body: statPanel('Registered collectors', d.total) }),
                      new SceneFlexItem({ body: statPanel('Healthy collectors', d.health.healthy) }),
                      new SceneFlexItem({ body: statPanel('Total pipelines', d.pipelines) }),
                    ],
                  }),
                  new SceneFlexLayout({
                    direction: 'row',
                    minHeight: 250,
                    children: [
                      new SceneFlexItem({
                        body: PanelBuilders.barchart()
                          .setTitle('Collectors by type')
                          .setData(
                            staticData(
                              categoryFrame(
                                'Types',
                                'Type',
                                d.types.map((t) => [t.type, t.count])
                              )
                            )
                          )
                          .setOption('xTickLabelSpacing', 100)
                          .setOption('legend', { showLegend: false })
                          .build(),
                      }),
                      new SceneFlexItem({
                        body: PanelBuilders.table()
                          .setTitle('Collectors by version')
                          .setData(staticData(versionsFrame(d)))
                          .build(),
                      }),
                      new SceneFlexItem({
                        body: PanelBuilders.barchart()
                          .setTitle('Collectors by OS')
                          .setData(
                            staticData(
                              categoryFrame(
                                'Operating systems',
                                'OS',
                                d.os.map((o) => [o.os, o.count])
                              )
                            )
                          )
                          .setOption('xTickLabelSpacing', 100)
                          .setOption('legend', { showLegend: false })
                          .build(),
                      }),
                    ],
                  }),
                ],
              }),
            }),
          ],
        }),
        new SceneFlexLayout({
          direction: 'row',
          minHeight: 200,
          children: [
            new SceneFlexItem({
              body: new UsagePanel({
                title: 'Usage against limits',
                rows: [
                  {
                    label: 'Collectors',
                    value: `${d.limits.collectors.percentage}%`,
                    description: `${d.limits.collectors.current.toLocaleString()} / ${d.limits.collectors.limit.toLocaleString()} allowed`,
                    percentage: d.limits.collectors.percentage,
                    color: usageColor(d.limits.collectors.percentage),
                    tooltip:
                      'Counts collectors that are currently reporting in; inactive ones are left out of this number.',
                  },
                  {
                    label: 'Configuration pipelines',
                    value: `${d.limits.pipelines.percentage}%`,
                    description: `${d.limits.pipelines.current.toLocaleString()} / ${d.limits.pipelines.limit.toLocaleString()} allowed`,
                    percentage: d.limits.pipelines.percentage,
                    color: usageColor(d.limits.pipelines.percentage),
                    tooltip: 'Every pipeline counts here, whether it is switched on or off.',
                  },
                ],
              }),
            }),
            new SceneFlexItem({
              body: new UsagePanel({
                title: 'Fleet signals',
                rows: [
                  {
                    label: 'Pipeline errors',
                    value: `${d.errors.percentage}%`,
                    description: `${d.errors.withErrors} / ${d.errors.total} collectors report a failing pipeline`,
                    percentage: d.errors.percentage,
                    color: 'error',
                  },
                  {
                    label: 'Configuration in sync',
                    value: `${d.sync.percentage}%`,
                    description: `${d.sync.inSync} / ${d.sync.inSync + d.sync.outOfSync} collectors are up to date`,
                    percentage: d.sync.percentage,
                    color: 'success',
                  },
                ],
              }),
            }),
          ],
        }),
      ],
    }),
  });
}
