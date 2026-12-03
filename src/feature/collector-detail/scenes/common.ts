import {
  EmbeddedScene,
  SceneControlsSpacer,
  SceneFlexItem,
  SceneFlexLayout,
  SceneObject,
  SceneQueryRunner,
  SceneRefreshPicker,
  SceneTimePicker,
  SceneTimeRange,
} from '@grafana/scenes';
import { DataQuery } from '@grafana/schema';

/** Label value quoted for PromQL / LogQL selectors. */
export function quoteLabelValue(value: string): string {
  return JSON.stringify(value);
}

/** Selector for an Alloy collector's self-monitoring series. */
export function alloyMetricsSelector(collectorId: string): string {
  return `job="integrations/alloy", collector_id=${quoteLabelValue(collectorId)}`;
}

/** Stream selector for an Alloy collector's own logs. */
export function alloyLogsSelector(collectorId: string): string {
  return `collector_id=${quoteLabelValue(collectorId)}, job="integrations/alloy"`;
}

export interface PromQuery {
  expr: string;
  legendFormat?: string;
  instant?: boolean;
  format?: 'time_series' | 'table' | 'heatmap';
}

export function promRunner(datasourceUid: string, queries: PromQuery[]): SceneQueryRunner {
  return new SceneQueryRunner({
    datasource: { type: 'prometheus', uid: datasourceUid },
    queries: queries.map((q, i): DataQuery & PromQuery & { range: boolean } => ({
      refId: String.fromCharCode(65 + i),
      range: !q.instant,
      ...q,
    })),
  });
}

export function lokiRunner(datasourceUid: string, expr: string): SceneQueryRunner {
  return new SceneQueryRunner({
    datasource: { type: 'loki', uid: datasourceUid },
    queries: [{ refId: 'A', expr, queryType: 'range', maxLines: 1000 } as DataQuery],
  });
}

interface Cell {
  body: SceneObject;
  minHeight?: number;
}

/** A row of equally sized panels. */
export function row(...cells: Cell[]): SceneFlexLayout {
  return new SceneFlexLayout({
    direction: 'row',
    children: cells.map((c) => new SceneFlexItem({ minHeight: c.minHeight ?? 300, body: c.body })),
  });
}

export function column(...children: Array<SceneFlexLayout | SceneFlexItem>): SceneFlexLayout {
  return new SceneFlexLayout({ direction: 'column', children });
}

/** Scene with the time range / refresh controls aligned right, like the cloud's health dashboards. */
export function dashboardScene(body: SceneFlexLayout, { refresh = '10s', from = 'now-3h' } = {}): EmbeddedScene {
  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from, to: 'now' }),
    controls: [
      new SceneControlsSpacer(),
      new SceneRefreshPicker({ isOnCanvas: true, refresh }),
      new SceneTimePicker({ isOnCanvas: true }),
    ],
    body,
  });
}
