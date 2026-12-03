import { config } from '@grafana/runtime';

type OrgRole = 'Viewer' | 'Editor' | 'Admin' | 'None';

const LEVEL: Record<OrgRole, number> = { None: 0, Viewer: 1, Editor: 2, Admin: 3 };

function currentRole(): OrgRole {
  const user = config.bootData?.user;
  if (user?.isGrafanaAdmin) {
    return 'Admin';
  }
  return ((user?.orgRole as OrgRole) || 'None') as OrgRole;
}

function atLeast(role: OrgRole): boolean {
  return LEVEL[currentRole()] >= LEVEL[role];
}

/** Viewers can read everything; Editors manage pipelines and collectors; Admins configure the plugin. */
export const canRead = () => atLeast('Viewer');
export const canWritePipelines = () => atLeast('Editor');
export const canWriteCollectors = () => atLeast('Editor');
export const canBootstrapHealthPipelines = () => atLeast('Editor');
export const isFleetAdmin = () => atLeast('Admin');

export const PIPELINE_WRITE_DENIED_TEXT = 'Only users with the Editor role or higher can modify pipelines.';
export const COLLECTOR_WRITE_DENIED_TEXT = 'Only users with the Editor role or higher can modify collectors.';
