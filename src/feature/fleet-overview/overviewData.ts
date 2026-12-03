import type { FleetSummary } from '../../gen/collectorfleetmanager/v1/fleet_pb';

export interface HealthCounts {
  healthy: number;
  warning: number;
  error: number;
  offline: number;
}

export interface UsageRow {
  current: number;
  limit: number;
  percentage: number;
}

export interface FleetOverviewData {
  total: number;
  pipelines: number;
  health: HealthCounts;
  healthyPercentage: number;
  types: Array<{ type: string; count: number }>;
  versions: Array<{ version: string; count: number; percentage: number }>;
  os: Array<{ os: string; count: number }>;
  limits: { collectors: UsageRow; pipelines: UsageRow };
  errors: { withErrors: number; total: number; percentage: number };
  sync: { inSync: number; outOfSync: number; percentage: number };
}

export function percentage(part: number, whole: number, digits = 0): number {
  if (!whole) {
    return 0;
  }
  const f = Math.pow(10, digits);
  return Math.round((part / whole) * 100 * f) / f;
}

/** Orders semantic versions newest first, tolerating a leading "v" and non-semver strings. */
export function compareVersionsDesc(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/, '')
      .split(/[.+-]/)
      .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x === y) {
      continue;
    }
    if (typeof x === 'number' && typeof y === 'number') {
      return y - x;
    }
    return String(y).localeCompare(String(x));
  }
  return 0;
}

export function toOverviewData(summary: FleetSummary): FleetOverviewData {
  const total = summary.collectors;
  const hs = summary.collectorsByHealth;
  const health: HealthCounts = {
    healthy: hs['healthy'] ?? 0,
    warning: hs['warning'] ?? 0,
    error: hs['error'] ?? 0,
    offline: (hs['inactive'] ?? 0) + (hs['offline'] ?? 0) + (hs['unknown'] ?? 0),
  };
  const byType = summary.collectorsByType;
  const types = [
    { type: 'OTel', count: byType['OTEL'] ?? 0 },
    { type: 'Alloy', count: byType['ALLOY'] ?? 0 },
  ].filter((t) => t.count > 0);
  const versions = Object.entries(summary.collectorsByVersion)
    .map(([version, count]) => ({ version, count, percentage: percentage(count, total, 1) }))
    .sort((a, b) => compareVersionsDesc(a.version, b.version));
  const os = Object.entries(summary.collectorsByOs).map(([name, count]) => ({ os: name, count }));
  const lc = summary.collectorQuota;
  const lp = summary.pipelineQuota;
  const pipelines = summary.pipelines;
  const inSync = summary.collectorsInSync;
  const outOfSync = summary.collectorsOutOfSync;
  return {
    total,
    pipelines,
    health,
    healthyPercentage: percentage(health.healthy, total),
    types,
    versions,
    os,
    limits: {
      collectors: {
        current: lc?.used ?? total,
        limit: lc?.limit ?? 0,
        percentage: percentage(lc?.used ?? 0, lc?.limit ?? 0),
      },
      pipelines: {
        current: lp?.used ?? pipelines,
        limit: lp?.limit ?? 0,
        percentage: percentage(lp?.used ?? 0, lp?.limit ?? 0),
      },
    },
    errors: { withErrors: health.error, total, percentage: percentage(health.error, total) },
    sync: { inSync, outOfSync, percentage: percentage(inSync, inSync + outOfSync) },
  };
}
