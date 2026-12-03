import { IconName } from '@grafana/data';

import { RemoteConfigStatuses } from '../../../gen/collector/v2/collector_pb';

/** Derived remote configuration status; `null` while the collector state has not loaded. */
export type RemoteConfigStatus = RemoteConfigStatuses | null;

export const PENDING_TITLE = 'Rollout in progress';
export const PENDING_DESCRIPTION =
  'A newer remote configuration exists. It will be picked up on the collector’s next poll.';
export const STALE_ROLLOUT_DESCRIPTION =
  'The collector still has not picked up the new configuration. It might be offline, or it might be failing to load it. Make sure the process is up and look through its logs.';
export const SERVER_CONFIG_LOAD_ERROR_TITLE = 'Failed to fetch the server configuration';
export const SERVER_CONFIG_LOAD_ERROR_DESCRIPTION =
  'Without the current server configuration it is unknown whether a rollout is still outstanding. Another attempt will be made shortly.';
export const SUCCESS_TITLE = 'Collector is running the latest configuration';

const {
  RemoteConfigStatuses_APPLIED: APPLIED,
  RemoteConfigStatuses_APPLYING: APPLYING,
  RemoteConfigStatuses_FAILED: FAILED,
  RemoteConfigStatuses_UNSET: UNSET,
} = RemoteConfigStatuses;

/**
 * Maps the raw status reported by the collector to the status shown in the UI. A FAILED report
 * while the effective config already equals the server config means the failure is stale (the
 * collector has since applied the current config) and a new apply is in progress.
 */
export function deriveRemoteConfigStatus(
  rawStatus: RemoteConfigStatuses | undefined,
  serverConfig: string | undefined,
  effectiveConfig: string
): RemoteConfigStatus {
  if (rawStatus === APPLIED) {
    return APPLIED;
  }
  if (rawStatus === FAILED) {
    return serverConfig !== effectiveConfig ? FAILED : APPLYING;
  }
  if (rawStatus !== undefined) {
    return rawStatus === APPLYING ? APPLYING : UNSET;
  }
  return null;
}

export function isConfigsReconciled(
  serverConfig: string | undefined,
  effectiveConfig: string,
  status: RemoteConfigStatus
): boolean {
  return serverConfig === effectiveConfig && status === APPLIED;
}

/**
 * The server holds a config the collector has not applied yet: either the configs differ while the
 * collector reports its last apply as successful, or they match while it is still applying.
 */
export function isPendingRollout(
  serverConfig: string | undefined,
  effectiveConfig: string,
  status: RemoteConfigStatus
): boolean {
  if (status === null || status === UNSET || serverConfig === undefined) {
    return false;
  }
  return (
    (serverConfig === effectiveConfig && status !== APPLIED) || (serverConfig !== effectiveConfig && status === APPLIED)
  );
}

export function shouldShowBothConfigOptions(
  serverConfig: string | undefined,
  effectiveConfig: string,
  status: RemoteConfigStatus
): boolean {
  return serverConfig !== effectiveConfig || status === APPLYING;
}

export function shouldShowConfigurationError(
  configurationError: boolean,
  serverConfig: string | undefined,
  effectiveConfig: string,
  status: RemoteConfigStatus
): boolean {
  return (
    configurationError &&
    serverConfig !== undefined &&
    serverConfig !== effectiveConfig &&
    (status === null || status === UNSET || status === FAILED)
  );
}

export function hasServerConfigLoadFailed(serverConfig: string | undefined, serverConfigError: unknown): boolean {
  return !!serverConfigError && serverConfig === undefined;
}

/** Collector error messages are `; `-separated; one entry per error. */
export function splitErrorMessage(message: string | undefined): string[] {
  return (message ?? '')
    .split('; ')
    .map((l) => l.trim())
    .filter(Boolean);
}

export interface ConfigurationBannerModel {
  kind: 'error' | 'load-error' | 'pending' | 'success';
  severity: 'error' | 'info' | 'success' | 'warning';
  title: string;
  description?: string;
  dismissible?: boolean;
  errors?: string[];
}

export function getConfigurationBannerModel(params: {
  serverConfig: string | undefined;
  effectiveConfig: string;
  status: RemoteConfigStatus;
  errors: string[];
  isRolloutStale?: boolean;
  serverConfigError?: unknown;
  serverConfigErrorMessage?: string;
}): ConfigurationBannerModel | null {
  const { serverConfig, effectiveConfig, status, errors, isRolloutStale = false } = params;

  if (serverConfig !== undefined && serverConfig !== effectiveConfig && status === FAILED) {
    return {
      kind: 'error',
      severity: 'error',
      title: `Configuration ${errors.length === 1 ? 'error' : 'errors'}`,
      errors,
    };
  }

  if (hasServerConfigLoadFailed(serverConfig, params.serverConfigError)) {
    const detail = params.serverConfigErrorMessage?.trim();
    return {
      kind: 'load-error',
      severity: 'error',
      title: SERVER_CONFIG_LOAD_ERROR_TITLE,
      description: detail
        ? `${SERVER_CONFIG_LOAD_ERROR_DESCRIPTION} (${detail})`
        : SERVER_CONFIG_LOAD_ERROR_DESCRIPTION,
      ...(errors.length ? { errors } : {}),
    };
  }

  if (isConfigsReconciled(serverConfig, effectiveConfig, status)) {
    if (!effectiveConfig.trim()) {
      return null;
    }
    return { kind: 'success', severity: 'success', title: SUCCESS_TITLE, dismissible: true };
  }

  if (isPendingRollout(serverConfig, effectiveConfig, status)) {
    return {
      kind: 'pending',
      severity: isRolloutStale ? 'warning' : 'info',
      title: PENDING_TITLE,
      description: isRolloutStale ? STALE_ROLLOUT_DESCRIPTION : PENDING_DESCRIPTION,
    };
  }

  return null;
}

/** Icon shown on the Configuration tab: error, stale warning or an "applying" spinner. */
export function getConfigurationTabIcon(params: {
  status: RemoteConfigStatus;
  configurationError: boolean;
  serverConfig: string | undefined;
  effectiveConfig: string;
  isRolloutStale?: boolean;
  serverConfigError?: unknown;
}): IconName | undefined {
  const { status, configurationError, serverConfig, effectiveConfig, isRolloutStale = false } = params;
  const showSpinner = status === APPLYING || isPendingRollout(serverConfig, effectiveConfig, status);
  const showError = shouldShowConfigurationError(configurationError, serverConfig, effectiveConfig, status);
  if (showError && !showSpinner) {
    return 'exclamation-circle';
  }
  if (hasServerConfigLoadFailed(serverConfig, params.serverConfigError)) {
    return 'exclamation-circle';
  }
  if (showSpinner) {
    return isRolloutStale ? 'exclamation-triangle' : 'spinner';
  }
  return undefined;
}

export type ConfigView = 'effective' | 'server';

export interface ConfigViewOption {
  label: string;
  value: ConfigView;
}

/** Which of "Effective config" / "Server config" the Configuration tab offers, with their explanations. */
export function getConfigurationViewModel(params: {
  serverConfig: string | undefined;
  effectiveConfig: string;
  status: RemoteConfigStatus;
}): { options: ConfigViewOption[]; defaultView: ConfigView; effectiveText: string; serverText: string } {
  const { serverConfig, effectiveConfig, status } = params;
  const onlyOne = (!serverConfig || !effectiveConfig) && status !== APPLYING;
  const effectiveText = onlyOne
    ? 'Effective config: the remote configuration loaded by the collector right now'
    : 'Effective config: the remote configuration loaded by the collector right now. It is replaced only once a new version loads without errors.';
  const serverText = onlyOne
    ? 'Server config: the most recent remote configuration delivered to the collector'
    : 'Server config: the newest version held by the server. The collector is not running it yet, either because no poll has happened since the change or because the collector rejected it.';

  if (onlyOne) {
    const option: ConfigViewOption = serverConfig
      ? { label: 'Server config', value: 'server' }
      : { label: 'Effective config', value: 'effective' };
    return { options: [option], defaultView: option.value, effectiveText, serverText };
  }
  if (shouldShowBothConfigOptions(serverConfig, effectiveConfig, status)) {
    return {
      options: [
        { label: 'Effective config', value: 'effective' },
        { label: 'Server config', value: 'server' },
      ],
      defaultView: 'effective',
      effectiveText,
      serverText,
    };
  }
  return {
    options: [{ label: 'Effective config', value: 'effective' }],
    defaultView: 'effective',
    effectiveText,
    serverText,
  };
}

/** Decodes the effective config files reported by the collector (bytes, or base64 strings over JSON). */
export function decodeEffectiveConfig(
  effectiveConfig: { configMap?: { configMap: Record<string, { body: Uint8Array | string }> } } | undefined
): string {
  const files = effectiveConfig?.configMap?.configMap;
  if (!files) {
    return '';
  }
  return Object.keys(files)
    .sort()
    .map((name) => {
      const body = files[name]?.body;
      try {
        if (typeof body === 'string') {
          return atob(body);
        }
        return body ? new TextDecoder().decode(body) : '';
      } catch {
        return '';
      }
    })
    .filter((text) => text !== '')
    .join('\n\n');
}

/** Normalises trailing whitespace so a server config and the effective config compare equal when applied. */
export function normalizeConfig(text: string | undefined): string | undefined {
  return text === undefined ? undefined : text.replace(/\s+$/, '');
}
