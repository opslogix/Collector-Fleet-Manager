import { timestampDate, type Timestamp } from '@bufbuild/protobuf/wkt';

import { dateTimeFormatTimeAgo, dateTimeFormatWithAbbrevation } from '@grafana/data';

import { Collector, CollectorType } from '../../../gen/collector/v2/collector_pb';
import { RESERVED_ATTRIBUTE_PREFIX } from '../constants';

export type CollectorDisplay =
  | { primary: string; secondary: string; hasDistinctName: true }
  | { primary: string; secondary?: undefined; hasDistinctName: false };

/** Name when set and different from the id, else the id. */
export function getCollectorDisplay(collector: Pick<Collector, 'id' | 'name'>): CollectorDisplay {
  const name = collector.name?.trim() ?? '';
  if (name && name !== collector.id) {
    return { primary: name, secondary: collector.id, hasDistinctName: true };
  }
  return { primary: collector.id, hasDistinctName: false };
}

export function isOtelCollector(collectorType: CollectorType | undefined): boolean {
  return collectorType === CollectorType.OTEL;
}

export function getCollectorVersion(collector: Pick<Collector, 'collectorType' | 'localAttributes'>): string {
  const attrs = collector.localAttributes ?? {};
  return (
    (isOtelCollector(collector.collectorType) ? attrs['service.version'] : attrs['collector.version']) || 'Unknown'
  );
}

export function getCollectorOs(collector: Pick<Collector, 'collectorType' | 'localAttributes'>): string | undefined {
  const attrs = collector.localAttributes ?? {};
  return (isOtelCollector(collector.collectorType) ? attrs['os.type'] : attrs['collector.os']) || undefined;
}

export function toDate(ts: Timestamp | undefined): Date | undefined {
  if (!ts) {
    return undefined;
  }
  const date = timestampDate(ts);
  return isNaN(date.getTime()) || date.getTime() <= 0 ? undefined : date;
}

export function getModifiedDate(collector: Pick<Collector, 'updatedAt' | 'createdAt'>): Date | undefined {
  return toDate(collector.updatedAt) ?? toDate(collector.createdAt);
}

export function formatTimeAgo(date: Date | undefined): string | undefined {
  return date ? dateTimeFormatTimeAgo(date) : undefined;
}

export function formatFullDate(date: Date | undefined): string | undefined {
  return date ? dateTimeFormatWithAbbrevation(date) : undefined;
}

/** Attributes shown as chips: hides reserved `collector.*` keys and locals overridden by a remote attribute. */
export function getVisibleAttributes(collector: Pick<Collector, 'localAttributes' | 'remoteAttributes'>): {
  remote: Record<string, string>;
  local: Record<string, string>;
} {
  const remote: Record<string, string> = {};
  const local: Record<string, string> = {};
  const remoteAttrs = collector.remoteAttributes ?? {};
  for (const [k, v] of Object.entries(remoteAttrs)) {
    if (!k.startsWith(RESERVED_ATTRIBUTE_PREFIX)) {
      remote[k] = v;
    }
  }
  for (const [k, v] of Object.entries(collector.localAttributes ?? {})) {
    if (!k.startsWith(RESERVED_ATTRIBUTE_PREFIX) && !Object.hasOwn(remoteAttrs, k)) {
      local[k] = v;
    }
  }
  return { remote, local };
}

const OS_DISPLAY_NAMES: Record<string, string> = {
  linux: 'Linux',
  darwin: 'macOS',
  windows: 'Windows',
  freebsd: 'FreeBSD',
};

export function osDisplayName(os: string | undefined): string {
  if (!os) {
    return 'Unknown';
  }
  return OS_DISPLAY_NAMES[os.toLowerCase()] ?? os;
}
