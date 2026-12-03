import { config } from '@grafana/runtime';

import { RESOURCES_PATH } from '../../../api/transport';
import { useAppContext } from '../../app/AppContext';

/** The Grafana URL collectors should use, from plugin settings or Grafana's root_url. */
export function usePublicGrafanaUrl(): string {
  const { jsonData } = useAppContext();
  const base = jsonData.publicUrl || config.appUrl || `${window.location.origin}${config.appSubUrl ?? ''}/`;
  return base.replace(/\/$/, '');
}

/** The base URL of this plugin's Fleet Management API, used in the remotecfg block. */
export function useFleetApiUrl(): string {
  return `${usePublicGrafanaUrl()}${RESOURCES_PATH}`;
}
