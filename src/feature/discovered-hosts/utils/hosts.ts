/**
 * Turns the scrape targets found in the metrics data source into one row per host, and decides for
 * each host whether it runs a collector of its own (managed), is only seen from the outside
 * (unmanaged), or cannot be matched with confidence (unknown).
 */

export enum HostStatus {
  Managed = 'managed',
  Unmanaged = 'unmanaged',
  Unknown = 'unknown',
}

/** One `up` series: a single scrape target as seen by one collector. */
export interface TargetSample {
  labels: Record<string, string>;
  /** Latest `up` value, or undefined when the target stopped reporting within the window. */
  up?: number;
  /** Unix time (ms) of the newest sample in the window. */
  lastSeen?: number;
}

export interface DiscoveredTarget {
  instance: string;
  job: string;
  /** Empty when the series carries no collector_id label. */
  collectorId: string;
  up?: boolean;
  lastSeen?: number;
}

export interface DiscoveredHost {
  /** Stable row id: the normalized host key. */
  key: string;
  /** Name shown in the table: the longest spelling seen (usually the FQDN). */
  name: string;
  /** Other spellings of the same host (short name, FQDN, ...). */
  aliases: string[];
  isIp: boolean;
  status: HostStatus;
  /** Collectors that run on this host (only when managed). */
  managedBy: string[];
  /** Collectors that scrape something on this host; '' means "no collector_id label". */
  seenBy: string[];
  jobs: string[];
  targets: DiscoveredTarget[];
  upCount: number;
  downCount: number;
  staleCount: number;
  lastSeen?: number;
}

/** What is known about a registered collector, for matching hosts to it. */
export interface CollectorIdentity {
  id: string;
  name?: string;
  attributes?: Record<string, string>;
  /** `instance` label of the collector's own self-monitoring series (its host name). */
  selfInstances?: string[];
}

/** Labels that name the host more precisely than `instance`, in order of preference. */
export const HOST_LABELS = ['hostname', 'host', 'node'] as const;

const LOCALHOST = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

export interface NormalizedHost {
  /** Lower-cased host without scheme, credentials, port or path. */
  full: string;
  /** First DNS label for names; the address itself for IPs. */
  short: string;
  isIp: boolean;
}

/**
 * Reduce an `instance`-style value to a host name: `https://user@Web01.corp.local:8443/metrics`
 * becomes `web01.corp.local`. Returns undefined when nothing usable is left.
 */
export function normalizeHost(raw: string | undefined): NormalizedHost | undefined {
  let s = (raw ?? '').trim().toLowerCase();
  if (!s) {
    return undefined;
  }
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.slice(s.lastIndexOf('@') + 1);

  let host: string;
  if (s.startsWith('[')) {
    // [ipv6]:port
    const end = s.indexOf(']');
    host = end > 0 ? s.slice(1, end) : s.slice(1);
  } else if ((s.match(/:/g) ?? []).length === 1) {
    host = s.split(':')[0];
  } else {
    // A bare IPv6 address (several colons) or a plain name.
    host = s;
  }
  host = host.replace(/\.$/, '');
  if (!host) {
    return undefined;
  }
  const isIp = IPV4_RE.test(host) || host.includes(':');
  return { full: host, short: isIp ? host : host.split('.')[0], isIp };
}

export function isLocalhost(host: NormalizedHost): boolean {
  return LOCALHOST.has(host.full);
}

/** The value that names the host of a target: a dedicated host label, else `instance`. */
export function hostLabelValue(labels: Record<string, string>): string {
  for (const l of HOST_LABELS) {
    if (labels[l]) {
      return labels[l];
    }
  }
  return labels.instance ?? '';
}

/** Attribute keys that hold a host name, e.g. `hostname`, `host.name`, `collector.hostname`. */
function isHostAttribute(key: string): boolean {
  return /host/i.test(key);
}

interface IdentityIndex {
  byFull: Map<string, Set<string>>;
  byShort: Map<string, Set<string>>;
  /** collector id -> its own host, for resolving `localhost` targets. */
  hostOf: Map<string, NormalizedHost>;
}

function addTo(map: Map<string, Set<string>>, key: string, id: string) {
  const set = map.get(key) ?? new Set<string>();
  set.add(id);
  map.set(key, set);
}

export function buildIdentityIndex(collectors: CollectorIdentity[]): IdentityIndex {
  const idx: IdentityIndex = { byFull: new Map(), byShort: new Map(), hostOf: new Map() };
  for (const c of collectors) {
    const names = [
      ...(c.selfInstances ?? []),
      ...Object.entries(c.attributes ?? {})
        .filter(([k]) => isHostAttribute(k))
        .map(([, v]) => v),
      c.id,
      c.name ?? '',
    ];
    for (const raw of names) {
      const h = normalizeHost(raw);
      if (!h || isLocalhost(h)) {
        continue;
      }
      addTo(idx.byFull, h.full, c.id);
      if (!h.isIp) {
        addTo(idx.byShort, h.short, c.id);
      }
      if (!idx.hostOf.has(c.id)) {
        // The first name in the list is the most reliable one (self-monitoring instance).
        idx.hostOf.set(c.id, h);
      }
    }
  }
  return idx;
}

function matchCollectors(host: NormalizedHost, idx: IdentityIndex): string[] {
  const ids = new Set<string>(idx.byFull.get(host.full) ?? []);
  if (!host.isIp) {
    for (const id of idx.byShort.get(host.short) ?? []) {
      ids.add(id);
    }
  }
  return [...ids].sort();
}

/** Group key: IPs as-is, names by their first label so `web01` and `web01.corp.local` merge. */
function groupKey(host: NormalizedHost): string {
  return host.isIp ? `ip:${host.full}` : `name:${host.short}`;
}

interface Group {
  spellings: Set<string>;
  host: NormalizedHost;
  targets: DiscoveredTarget[];
}

/**
 * Build the host table from `up` samples and the registered collectors. Series of the collectors'
 * own self-monitoring (job="integrations/alloy") should already be excluded by the query.
 */
export function buildDiscoveredHosts(samples: TargetSample[], collectors: CollectorIdentity[]): DiscoveredHost[] {
  const idx = buildIdentityIndex(collectors);
  const groups = new Map<string, Group>();

  for (const s of samples) {
    const collectorId = s.labels.collector_id ?? '';
    let host = normalizeHost(hostLabelValue(s.labels));
    if (host && isLocalhost(host) && collectorId) {
      // A collector scraping localhost is looking at its own machine.
      host = idx.hostOf.get(collectorId) ?? normalizeHost(collectorId) ?? host;
    }
    const key = host ? groupKey(host) : 'none:';
    const group = groups.get(key) ?? {
      spellings: new Set<string>(),
      host: host ?? { full: '', short: '', isIp: false },
      targets: [],
    };
    if (host) {
      group.spellings.add(host.full);
    }
    group.targets.push({
      instance: s.labels.instance ?? '',
      job: s.labels.job ?? '',
      collectorId,
      up: s.up === undefined ? undefined : s.up > 0,
      lastSeen: s.lastSeen,
    });
    groups.set(key, group);
  }

  const out: DiscoveredHost[] = [];
  for (const [key, g] of groups) {
    const spellings = [...g.spellings].sort((a, b) => b.length - a.length || a.localeCompare(b));
    const name = spellings[0] ?? '';
    const managedBy = new Set<string>();
    for (const sp of spellings) {
      const h = normalizeHost(sp);
      if (h) {
        matchCollectors(h, idx).forEach((id) => managedBy.add(id));
      }
    }
    let status: HostStatus;
    if (managedBy.size > 0) {
      status = HostStatus.Managed;
    } else if (!name || g.host.isIp || LOCALHOST.has(name)) {
      status = HostStatus.Unknown;
    } else {
      status = HostStatus.Unmanaged;
    }
    const targets = [...g.targets].sort(
      (a, b) =>
        a.job.localeCompare(b.job) || a.instance.localeCompare(b.instance) || a.collectorId.localeCompare(b.collectorId)
    );
    const lastSeen = Math.max(...targets.map((t) => t.lastSeen ?? 0));
    out.push({
      key,
      name,
      aliases: spellings.slice(1),
      isIp: g.host.isIp,
      status,
      managedBy: [...managedBy].sort(),
      seenBy: [...new Set(targets.map((t) => t.collectorId))].sort(),
      jobs: [...new Set(targets.map((t) => t.job).filter(Boolean))].sort(),
      targets,
      upCount: targets.filter((t) => t.up === true).length,
      downCount: targets.filter((t) => t.up === false).length,
      staleCount: targets.filter((t) => t.up === undefined).length,
      lastSeen: lastSeen > 0 ? lastSeen : undefined,
    });
  }
  return out.sort((a, b) => statusOrder(a.status) - statusOrder(b.status) || a.name.localeCompare(b.name));
}

function statusOrder(s: HostStatus): number {
  return s === HostStatus.Unmanaged ? 0 : s === HostStatus.Unknown ? 1 : 2;
}

export interface HostFilters {
  search: string;
  status?: HostStatus;
}

export function filterHosts(hosts: DiscoveredHost[], { search, status }: HostFilters): DiscoveredHost[] {
  const q = search.trim().toLowerCase();
  return hosts.filter((h) => {
    if (status && h.status !== status) {
      return false;
    }
    if (!q) {
      return true;
    }
    return [h.name, ...h.aliases, ...h.jobs, ...h.seenBy, ...h.managedBy, ...h.targets.map((t) => t.instance)].some(
      (v) => v.toLowerCase().includes(q)
    );
  });
}

export function countByStatus(hosts: DiscoveredHost[]): Record<HostStatus, number> {
  const counts = { [HostStatus.Managed]: 0, [HostStatus.Unmanaged]: 0, [HostStatus.Unknown]: 0 };
  for (const h of hosts) {
    counts[h.status]++;
  }
  return counts;
}

/** Number of targets whose series carry no collector_id label. */
export function countUnattributedTargets(hosts: DiscoveredHost[]): number {
  return hosts.reduce((n, h) => n + h.targets.filter((t) => !t.collectorId).length, 0);
}
