import { createClient, Interceptor, type Client } from '@connectrpc/connect';
import { createConnectTransport } from '@connectrpc/connect-web';
import { config } from '@grafana/runtime';

import { CollectorService as CollectorServiceV1 } from '../gen/collector/v1/collector_pb';
import { CollectorService } from '../gen/collector/v2/collector_pb';
import { PipelineService } from '../gen/pipeline/v2/pipeline_pb';
import { FleetService } from '../gen/collectorfleetmanager/v1/fleet_pb';
import { PLUGIN_ID } from '../constants';

/** Path of the plugin's resource API relative to the Grafana root. */
export const RESOURCES_PATH = `/api/plugins/${PLUGIN_ID}/resources`;

/** Absolute base URL of the Fleet Management API served by this plugin. */
export function fleetApiBaseUrl(): string {
  const appUrl = (config.appUrl || window.location.origin + '/').replace(/\/$/, '');
  return `${appUrl}${RESOURCES_PATH}`;
}

/** Grafana's own headers so requests are attributed to the signed-in session and org. */
const grafanaHeaders: Interceptor = (next) => async (req) => {
  const orgId = config.bootData?.user?.orgId;
  if (orgId) {
    req.header.set('X-Grafana-Org-Id', String(orgId));
  }
  return next(req);
};

export const transport = createConnectTransport({
  baseUrl: `${config.appSubUrl ?? ''}${RESOURCES_PATH}`,
  useBinaryFormat: false,
  interceptors: [grafanaHeaders],
  fetch: (input, init) => fetch(input, { ...init, credentials: 'same-origin' }),
});

export const collectorClient: Client<typeof CollectorService> = createClient(CollectorService, transport);
export const collectorV1Client: Client<typeof CollectorServiceV1> = createClient(CollectorServiceV1, transport);
export const pipelineClient: Client<typeof PipelineService> = createClient(PipelineService, transport);
/** CollectorFleetManager's own calls that the public Fleet Management API does not cover. */
export const fleetClient: Client<typeof FleetService> = createClient(FleetService, transport);
