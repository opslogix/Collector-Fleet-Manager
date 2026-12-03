import { RemoteConfigStatuses } from '../../../gen/collector/v2/collector_pb';
import { getStatusKind } from '../../collector-list/components/CollectorStatus';
import {
  decodeEffectiveConfig,
  deriveRemoteConfigStatus,
  getConfigurationBannerModel,
  getConfigurationTabIcon,
  getConfigurationViewModel,
  isPendingRollout,
  normalizeConfig,
  PENDING_TITLE,
  SERVER_CONFIG_LOAD_ERROR_TITLE,
  splitErrorMessage,
  STALE_ROLLOUT_DESCRIPTION,
  SUCCESS_TITLE,
} from './remoteConfigStatus';

const {
  RemoteConfigStatuses_APPLIED: APPLIED,
  RemoteConfigStatuses_APPLYING: APPLYING,
  RemoteConfigStatuses_FAILED: FAILED,
  RemoteConfigStatuses_UNSET: UNSET,
} = RemoteConfigStatuses;

const banner = (p: Partial<Parameters<typeof getConfigurationBannerModel>[0]>) =>
  getConfigurationBannerModel({ serverConfig: 'a', effectiveConfig: 'a', status: APPLIED, errors: [], ...p });

describe('deriveRemoteConfigStatus', () => {
  it('treats a FAILED report as stale once the effective config caught up', () => {
    expect(deriveRemoteConfigStatus(FAILED, 'new', 'old')).toBe(FAILED);
    expect(deriveRemoteConfigStatus(FAILED, 'same', 'same')).toBe(APPLYING);
    expect(deriveRemoteConfigStatus(APPLIED, 'x', 'y')).toBe(APPLIED);
    expect(deriveRemoteConfigStatus(UNSET, 'x', 'y')).toBe(UNSET);
    expect(deriveRemoteConfigStatus(undefined, 'x', 'y')).toBeNull();
  });
});

describe('isPendingRollout', () => {
  it('is pending when the server config changed after a successful apply', () => {
    expect(isPendingRollout('new', 'old', APPLIED)).toBe(true);
    expect(isPendingRollout('same', 'same', APPLYING)).toBe(true);
    expect(isPendingRollout('same', 'same', APPLIED)).toBe(false);
    expect(isPendingRollout('new', 'old', UNSET)).toBe(false);
    expect(isPendingRollout(undefined, 'old', APPLIED)).toBe(false);
  });
});

describe('getConfigurationBannerModel', () => {
  it('shows configuration errors when the server config could not be applied', () => {
    const model = banner({ serverConfig: 'new', effectiveConfig: 'old', status: FAILED, errors: ['e1', 'e2'] });
    expect(model).toMatchObject({
      kind: 'error',
      severity: 'error',
      title: 'Configuration errors',
      errors: ['e1', 'e2'],
    });
    expect(banner({ serverConfig: 'new', effectiveConfig: 'old', status: FAILED, errors: ['e1'] })?.title).toBe(
      'Configuration error'
    );
  });

  it('reports a failed server config load', () => {
    const model = banner({
      serverConfig: undefined,
      serverConfigError: new Error('x'),
      serverConfigErrorMessage: 'boom',
    });
    expect(model?.kind).toBe('load-error');
    expect(model?.title).toBe(SERVER_CONFIG_LOAD_ERROR_TITLE);
    expect(model?.description).toContain('(boom)');
  });

  it('shows a dismissible success banner only for a non-empty applied config', () => {
    expect(banner({})).toMatchObject({ kind: 'success', title: SUCCESS_TITLE, dismissible: true });
    expect(banner({ serverConfig: '', effectiveConfig: '' })).toBeNull();
  });

  it('shows a pending rollout, as a warning once stale', () => {
    expect(banner({ serverConfig: 'new', effectiveConfig: 'old' })).toMatchObject({
      kind: 'pending',
      severity: 'info',
      title: PENDING_TITLE,
    });
    expect(banner({ serverConfig: 'new', effectiveConfig: 'old', isRolloutStale: true })).toMatchObject({
      severity: 'warning',
      description: STALE_ROLLOUT_DESCRIPTION,
    });
  });

  it('shows nothing before the collector reported a status', () => {
    expect(banner({ serverConfig: 'new', effectiveConfig: 'old', status: null })).toBeNull();
  });
});

describe('getConfigurationTabIcon', () => {
  const base = { configurationError: false, serverConfig: 'a', effectiveConfig: 'a', status: APPLIED };
  it('picks error, spinner and stale icons', () => {
    expect(getConfigurationTabIcon(base)).toBeUndefined();
    expect(getConfigurationTabIcon({ ...base, configurationError: true, serverConfig: 'b', status: FAILED })).toBe(
      'exclamation-circle'
    );
    expect(getConfigurationTabIcon({ ...base, serverConfig: 'b' })).toBe('spinner');
    expect(getConfigurationTabIcon({ ...base, serverConfig: 'b', isRolloutStale: true })).toBe('exclamation-triangle');
    expect(getConfigurationTabIcon({ ...base, serverConfig: undefined, serverConfigError: new Error('x') })).toBe(
      'exclamation-circle'
    );
  });
});

describe('getConfigurationViewModel', () => {
  it('offers both views only when the configs differ', () => {
    expect(getConfigurationViewModel({ serverConfig: 'a', effectiveConfig: 'b', status: FAILED }).options).toHaveLength(
      2
    );
    expect(getConfigurationViewModel({ serverConfig: 'a', effectiveConfig: 'a', status: APPLIED }).options).toEqual([
      { label: 'Effective config', value: 'effective' },
    ]);
    expect(getConfigurationViewModel({ serverConfig: 'a', effectiveConfig: '', status: UNSET }).defaultView).toBe(
      'server'
    );
  });
});

describe('effective config helpers', () => {
  it('decodes bytes and base64 bodies in file order', () => {
    const decoded = decodeEffectiveConfig({
      configMap: {
        configMap: { b: { body: new TextEncoder().encode('second') }, a: { body: btoa('first') } },
      },
    });
    expect(decoded).toBe('first\n\nsecond');
    expect(decodeEffectiveConfig(undefined)).toBe('');
  });

  it('normalises trailing whitespace and splits error messages', () => {
    expect(normalizeConfig('x\n\n')).toBe('x');
    expect(normalizeConfig(undefined)).toBeUndefined();
    expect(splitErrorMessage('a; b; ')).toEqual(['a', 'b']);
  });
});

describe('getStatusKind', () => {
  it('prioritises rollout, inactivity and config errors over health', () => {
    expect(getStatusKind({ healthStatus: 'healthy', isApplying: true })).toBe('applying');
    expect(getStatusKind({ healthStatus: 'healthy', isApplying: true, isRolloutStale: true })).toBe('unresponsive');
    expect(getStatusKind({ healthStatus: 'warning', markedInactive: true })).toBe('inactive');
    expect(getStatusKind({ healthStatus: 'error', remoteConfigStatus: FAILED })).toBe('configError');
    expect(getStatusKind({ healthStatus: 'warning' })).toBe('warning');
    expect(getStatusKind({ healthStatus: '' })).toBe('unavailable');
  });
});
