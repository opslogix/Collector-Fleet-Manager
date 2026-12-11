import { HOST_LABELS, TargetSample } from './hosts';

/** Look-back windows offered in the tab, with the subquery step used for "last seen". */
export const WINDOWS = [
  { label: 'Last hour', value: '1h', step: '1m' },
  { label: 'Last 24 hours', value: '24h', step: '5m' },
  { label: 'Last 7 days', value: '7d', step: '30m' },
] as const;

export type WindowValue = (typeof WINDOWS)[number]['value'];
export const DEFAULT_WINDOW: WindowValue = '24h';

/** Job of the collectors' own self-monitoring series; those describe collectors, not discovered hosts. */
export const SELF_MONITORING_JOB = 'integrations/alloy';

const GROUP_BY = ['collector_id', 'job', 'instance', ...HOST_LABELS].join(', ');
/** Jobs of network discovery's SNMP polls; those devices are listed under Network devices. */
export const NETWORK_DISCOVERY_JOB_PREFIX = 'cfm/network-discovery/';
const TARGETS = `up{job!="${SELF_MONITORING_JOB}", job!~"${NETWORK_DISCOVERY_JOB_PREFIX}.*"}`;

export function discoveryQueries(windowValue: WindowValue) {
  const step = WINDOWS.find((w) => w.value === windowValue)?.step ?? '5m';
  return {
    /** Current state of every target (default 5 minute look-back). */
    current: `max by (${GROUP_BY}) (${TARGETS})`,
    /** Newest sample time (seconds) of every target seen within the window. */
    lastSeen: `max by (${GROUP_BY}) (max_over_time(timestamp(${TARGETS})[${windowValue}:${step}]))`,
    /** Host name of each collector, from its self-monitoring series. */
    collectorHosts: `group by (collector_id, instance) (last_over_time(alloy_build_info{job="${SELF_MONITORING_JOB}"}[${windowValue}]))`,
  };
}

/** Subset of a data frame as returned by /api/ds/query. */
export interface DsFrame {
  schema?: { fields?: Array<{ name?: string; type?: string; labels?: Record<string, string> }> };
  data?: { values?: unknown[][] };
}

export interface LabeledValue {
  labels: Record<string, string>;
  value: number;
}

/** One entry per series: its labels and the last numeric value. */
export function parseFrames(frames: DsFrame[] | undefined): LabeledValue[] {
  const out: LabeledValue[] = [];
  for (const frame of frames ?? []) {
    const fields = frame.schema?.fields ?? [];
    const idx = fields.findIndex((f) => f.type === 'number');
    if (idx < 0) {
      continue;
    }
    const column = frame.data?.values?.[idx] ?? [];
    const raw = column[column.length - 1];
    const value = typeof raw === 'number' ? raw : Number(raw);
    if (column.length === 0 || Number.isNaN(value)) {
      continue;
    }
    out.push({ labels: { ...(fields[idx].labels ?? {}) }, value });
  }
  return out;
}

/** Stable identity of a target series across the two queries. */
export function seriesKey(labels: Record<string, string>): string {
  return ['collector_id', 'job', 'instance', ...HOST_LABELS].map((l) => labels[l] ?? '').join('\u0000');
}

/** Merge "last seen" and "current" results into one sample per target. */
export function mergeTargetSamples(lastSeen: LabeledValue[], current: LabeledValue[]): TargetSample[] {
  const byKey = new Map<string, TargetSample>();
  for (const s of lastSeen) {
    byKey.set(seriesKey(s.labels), { labels: s.labels, lastSeen: s.value * 1000 });
  }
  const now = Date.now();
  for (const s of current) {
    const key = seriesKey(s.labels);
    const existing = byKey.get(key);
    if (existing) {
      existing.up = s.value;
    } else {
      byKey.set(key, { labels: s.labels, up: s.value, lastSeen: now });
    }
  }
  return [...byKey.values()];
}

/** collector id -> host names from the self-monitoring series. */
export function collectorHostMap(series: LabeledValue[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const s of series) {
    const id = s.labels.collector_id;
    const instance = s.labels.instance;
    if (id && instance) {
      map.set(id, [...(map.get(id) ?? []), instance]);
    }
  }
  return map;
}
