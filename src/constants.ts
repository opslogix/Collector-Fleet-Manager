import pluginJson from './plugin.json';

export const PLUGIN_ID = pluginJson.id;
export const PLUGIN_BASE_URL = `/a/${PLUGIN_ID}`;

/** The remote-configuration section and its sub-paths (relative to `fleet-management/`). */
export const RC_PATH = 'remote-configuration';
export const RC_CREATE_CONFIGURATION_PATH = `${RC_PATH}/create-configuration`;
export const RC_UPDATE_CONFIGURATION_PATH = `${RC_PATH}/update-configuration`;
export const RC_PIPELINE_HISTORY_DETAIL_PATH = `${RC_PATH}/pipeline-history-detail`;

export const FLEET_MANAGEMENT_PATH = 'fleet-management';
export const FLEET_INVENTORY_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/fleet-inventory`;
export const REMOTE_CONFIGURATION_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/${RC_PATH}`;
export const CREATE_CONFIGURATION_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/${RC_CREATE_CONFIGURATION_PATH}`;
export const UPDATE_CONFIGURATION_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/${RC_UPDATE_CONFIGURATION_PATH}`;
export const PIPELINE_HISTORY_DETAIL_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/${RC_PIPELINE_HISTORY_DETAIL_PATH}`;
export const PIPELINES_HISTORY_URL = `${PLUGIN_BASE_URL}/${FLEET_MANAGEMENT_PATH}/pipelines-history`;
export const DISCOVERED_HOSTS_PATH = 'discovered-hosts';
export const DISCOVERED_HOSTS_URL = `${PLUGIN_BASE_URL}/${DISCOVERED_HOSTS_PATH}`;
export const NETWORK_DEVICES_PATH = 'network-devices';
export const NETWORK_DEVICES_URL = `${PLUGIN_BASE_URL}/${NETWORK_DEVICES_PATH}`;
export const CONFIG_PAGE_URL = `/plugins/${PLUGIN_ID}`;

export const FLEET_MANAGEMENT_DOCS_URL = 'https://grafana.com/docs/grafana-cloud/send-data/fleet-management/';
export const FLEET_MANAGEMENT_API_DOCS_URL =
  'https://grafana.com/docs/grafana-cloud/send-data/fleet-management/api-reference/';
export const ALLOY_REMOTECFG_DOCS_URL = 'https://grafana.com/docs/alloy/latest/reference/config-blocks/remotecfg/';
