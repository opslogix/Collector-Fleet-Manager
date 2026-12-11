import { DeviceState, DeviceStatus, NetworkDevice, ScanConfig } from '../api';

/** Splits a text area of addresses into entries (newlines, commas or spaces). */
export function splitList(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Matchers are one per line because a regex may contain commas. */
export function splitLines(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Uptime as "12d 3h", "3h 4m" or "4m". */
export function formatUptime(seconds: number | undefined): string {
  if (!seconds || seconds <= 0) {
    return '';
  }
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) {
    return `${d}d ${h}h`;
  }
  if (h > 0) {
    return `${h}h ${m}m`;
  }
  return `${m}m`;
}

/** Numeric sort key for IPv4 addresses so 10.0.0.9 sorts before 10.0.0.10. */
export function addressSortKey(address: string): string {
  const parts = address.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    return parts.map((p) => p.padStart(3, '0')).join('.');
  }
  return address;
}

export function deviceLabel(d: Pick<NetworkDevice, 'sysName' | 'address'>): string {
  return d.sysName || d.address;
}

export interface DeviceFilter {
  search?: string;
  state?: DeviceState | 'active';
  status?: DeviceStatus;
  kind?: string;
  scanId?: number;
}

/** Filters devices. The "active" state hides ignored devices. */
export function filterDevices(devices: NetworkDevice[], f: DeviceFilter): NetworkDevice[] {
  const q = (f.search ?? '').trim().toLowerCase();
  return devices.filter((d) => {
    if (f.state === 'active' ? d.state === 'ignored' : f.state && d.state !== f.state) {
      return false;
    }
    if (f.status && d.status !== f.status) {
      return false;
    }
    if (f.kind && d.kind !== f.kind) {
      return false;
    }
    if (f.scanId && d.scanId !== f.scanId) {
      return false;
    }
    if (!q) {
      return true;
    }
    return [d.address, d.sysName, d.vendor, d.model, d.sysDescr, d.sysLocation, d.collectorId, d.scanName, d.foundVia]
      .filter(Boolean)
      .some((v) => v.toLowerCase().includes(q));
  });
}

export function countBy<T extends string>(
  devices: NetworkDevice[],
  key: (d: NetworkDevice) => T
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of devices) {
    const k = key(d);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export const DEFAULT_SCAN: ScanConfig = {
  name: '',
  description: '',
  enabled: true,
  ranges: [],
  exclude: [],
  port: 161,
  matchers: [],
  version: '2c',
  communityEnv: 'SNMP_COMMUNITY',
  usernameEnv: 'SNMP_USERNAME',
  securityLevel: 'authPriv',
  authProtocol: 'SHA',
  authPasswordEnv: 'SNMP_AUTH_PASSWORD',
  privProtocol: 'AES',
  privPasswordEnv: 'SNMP_PRIV_PASSWORD',
  interval: '30m',
  timeout: '2s',
  neighbors: true,
  followNeighbors: false,
  followRanges: [],
  maxLearned: 256,
  tokenEnv: 'FLEET_API_TOKEN',
  sendMetrics: false,
};

/** Name rule shared with the backend (it becomes part of a pipeline name). */
export const SCAN_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/;

/** Turns a free-form title into a valid discovery name. */
export function toScanName(title: string): string {
  let s = title
    .trim()
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (s && !/^[a-z_]/.test(s)) {
    s = `_${s}`;
  }
  return s.slice(0, 40);
}

/** Environment variables a collector needs for a discovery, for the setup hint. */
export function requiredEnv(c: ScanConfig): string[] {
  const out: string[] = [];
  if (c.version === '3') {
    out.push(c.usernameEnv || 'SNMP_USERNAME');
    if (c.securityLevel !== 'noAuthNoPriv') {
      out.push(c.authPasswordEnv || 'SNMP_AUTH_PASSWORD');
    }
    if (c.securityLevel === 'authPriv') {
      out.push(c.privPasswordEnv || 'SNMP_PRIV_PASSWORD');
    }
  } else {
    out.push(c.communityEnv || 'SNMP_COMMUNITY');
  }
  out.push(c.tokenEnv || 'FLEET_API_TOKEN', 'FLEET_COLLECTOR_ID');
  if (c.sendMetrics) {
    out.push('FLEET_RW_API_KEY');
  }
  return out;
}
