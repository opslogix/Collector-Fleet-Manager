import { getBackendSrv } from '@grafana/runtime';
import { lastValueFrom } from 'rxjs';

import { RESOURCES_PATH } from './transport';

export interface ServerInfo {
  unhealthyAfterSeconds: number;
  inactiveAfterMinutes: number;
  maxPipelines: number;
  maxCollectors: number;
  /** True when the plugin has endpoints to generate self-monitoring pipelines for. */
  selfMonitoringReady: boolean;
}

export async function fetchServerInfo(): Promise<ServerInfo> {
  const res = await lastValueFrom(
    getBackendSrv().fetch<ServerInfo>({ url: `${RESOURCES_PATH}/info`, showErrorAlert: false })
  );
  return res.data;
}
