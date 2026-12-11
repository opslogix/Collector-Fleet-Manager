import { ConfigType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { PIPELINE_NAME_RE } from '../../utils/matchers';
import { CONFIGURATION_TEMPLATES, filterTemplates, getTemplate, Platform } from '../catalog';

describe('template catalog', () => {
  it('has unique ids and valid default names', () => {
    const ids = CONFIGURATION_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of CONFIGURATION_TEMPLATES) {
      expect(t.defaultName).toMatch(PIPELINE_NAME_RE);
      expect(t.platforms.length).toBeGreaterThan(0);
    }
  });

  it('never uses root-only Alloy blocks', () => {
    for (const t of CONFIGURATION_TEMPLATES.filter((x) => x.configType === ConfigType.ALLOY)) {
      expect(t.contents).not.toMatch(/^(logging|tracing|http|remotecfg|livedebugging)\s*\{/m);
    }
  });

  it('stamps collector_id on every metric a template sends', () => {
    const withMetrics = CONFIGURATION_TEMPLATES.filter((t) => t.contents.includes('prometheus.remote_write "'));
    expect(withMetrics.length).toBeGreaterThan(0);
    for (const t of withMetrics) {
      expect(t.contents).toContain('external_labels = {"collector_id" = sys.env("FLEET_COLLECTOR_ID")}');
    }
  });

  it('covers the required integrations', () => {
    for (const id of [
      'otlp-receiver',
      'linux-node',
      'macos-node',
      'windows',
      'docker',
      'kubernetes',
      'systemd-journal',
      'file-logs',
      'prometheus-scrape',
      'alloy-self-monitoring',
      'mysql',
      'postgres',
      'redis',
      'nginx',
      'apache-http',
      'kafka',
      'snmp',
      'blackbox',
      'syslog',
    ]) {
      expect(getTemplate(id)).toBeDefined();
    }
  });

  it('filters by collector type and platform', () => {
    const windows = filterTemplates(CONFIGURATION_TEMPLATES, {
      configType: ConfigType.ALLOY,
      platform: Platform.Windows,
    });
    expect(windows.map((t) => t.id)).toContain('windows');
    expect(windows.map((t) => t.id)).not.toContain('linux-node');
    const k8s = filterTemplates(CONFIGURATION_TEMPLATES, {
      configType: ConfigType.ALLOY,
      platform: Platform.Kubernetes,
    });
    expect(k8s.map((t) => t.id)).toContain('kubernetes');
    const otel = filterTemplates(CONFIGURATION_TEMPLATES, { configType: ConfigType.OTEL });
    expect(otel.every((t) => t.configType === ConfigType.OTEL)).toBe(true);
  });

  it('searches name, description and keywords with all terms', () => {
    const ids = (search: string) =>
      filterTemplates(CONFIGURATION_TEMPLATES, { configType: ConfigType.ALLOY, search }).map((t) => t.id);
    expect(ids('postgres')).toEqual(['postgres']);
    expect(ids('JOURNALD')).toEqual(['systemd-journal']);
    expect(ids('cadvisor docker')).toEqual(['docker']);
    expect(ids('nothing-matches-this')).toEqual([]);
  });
});
