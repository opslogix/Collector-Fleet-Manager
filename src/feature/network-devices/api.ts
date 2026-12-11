import { getBackendSrv } from '@grafana/runtime';
import { lastValueFrom } from 'rxjs';

import { RESOURCES_PATH } from '../../api/transport';

const BASE = `${RESOURCES_PATH}/network`;

export type SnmpVersion = '2c' | '3';
export type SecurityLevel = 'noAuthNoPriv' | 'authNoPriv' | 'authPriv';

/** A discovery definition. Credentials are never stored: the *Env fields name environment variables on the collector. */
export interface ScanConfig {
  name: string;
  description?: string;
  enabled: boolean;
  ranges: string[];
  exclude?: string[];
  port?: number;
  matchers: string[];
  version: SnmpVersion;
  communityEnv?: string;
  usernameEnv?: string;
  securityLevel?: SecurityLevel;
  authProtocol?: string;
  authPasswordEnv?: string;
  privProtocol?: string;
  privPasswordEnv?: string;
  interval?: string;
  timeout?: string;
  neighbors: boolean;
  followNeighbors: boolean;
  followRanges?: string[];
  maxLearned?: number;
  tokenEnv: string;
  sendMetrics: boolean;
}

export interface Scan {
  id: number;
  config: ScanConfig;
  learned: string[];
  targetCount: number;
  pipelineName: string;
  pipelineId?: string;
  devices: number;
  responding: number;
  createdAt: string;
  updatedAt: string;
}

export type DeviceStatus = 'responding' | 'not_responding' | 'neighbor_only';
export type DeviceState = 'new' | 'acknowledged' | 'ignored';

export interface NetworkDevice {
  address: string;
  sysName: string;
  sysDescr: string;
  sysObjectId: string;
  sysLocation: string;
  sysContact: string;
  uptimeSeconds: number;
  vendor: string;
  enterpriseNumber?: number;
  kind: string;
  model: string;
  scanId: number;
  scanName: string;
  collectorId: string;
  foundVia: string;
  snmpOk: boolean;
  status: DeviceStatus;
  state: DeviceState;
  firstSeen: string;
  lastSeen: string;
  lastPolled?: string;
  neighborCount: number;
}

export interface Neighbor {
  deviceAddress: string;
  protocol: 'lldp' | 'cdp';
  localPort: string;
  remoteName: string;
  remotePort: string;
  remoteAddress: string;
  remotePlatform: string;
  remoteChassis: string;
  remoteKnown: boolean;
  lastSeen: string;
}

export interface Preview {
  contents: string;
  targetCount: number;
  config: ScanConfig;
}

/** Error message from a failed backend request. */
export function errorMessage(err: unknown): string {
  const e = err as { data?: { error?: string; message?: string }; message?: string; statusText?: string };
  return e?.data?.error || e?.data?.message || e?.message || e?.statusText || String(err);
}

async function call<T>(method: string, path: string, data?: unknown): Promise<T> {
  const res = await lastValueFrom(
    getBackendSrv().fetch<T>({ method, url: `${BASE}${path}`, data, showErrorAlert: false })
  );
  return res.data;
}

export const networkApi = {
  listScans: () => call<{ scans: Scan[] }>('GET', '/scans').then((r) => r.scans),
  createScan: (config: ScanConfig) => call<Scan>('POST', '/scans', config),
  updateScan: (id: number, config: ScanConfig) => call<Scan>('PUT', `/scans/${id}`, config),
  deleteScan: (id: number) => call<unknown>('DELETE', `/scans/${id}`),
  clearLearned: (id: number) => call<Scan>('DELETE', `/scans/${id}/learned`),
  preview: (config: ScanConfig, id?: number) => call<Preview>('POST', '/scans/preview', { id: id ?? 0, config }),
  listDevices: () => call<{ devices: NetworkDevice[] }>('GET', '/devices').then((r) => r.devices),
  getDevice: (address: string) =>
    call<{ device: NetworkDevice; neighbors: Neighbor[] }>('GET', `/devices/${encodeURIComponent(address)}`),
  setState: (addresses: string[], state: DeviceState) =>
    call<{ updated: number }>('POST', '/devices/state', { addresses, state }),
  deleteDevices: (addresses: string[]) => call<{ deleted: number }>('POST', '/devices/delete', { addresses }),
  listNeighbors: () => call<{ neighbors: Neighbor[] }>('GET', '/neighbors').then((r) => r.neighbors),
};

export const networkKeys = {
  all: ['network'] as const,
  scans: ['network', 'scans'] as const,
  devices: ['network', 'devices'] as const,
  device: (address: string) => ['network', 'devices', address] as const,
  neighbors: ['network', 'neighbors'] as const,
};
