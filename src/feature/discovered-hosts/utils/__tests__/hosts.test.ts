import {
  buildDiscoveredHosts,
  CollectorIdentity,
  countByStatus,
  countUnattributedTargets,
  filterHosts,
  HostStatus,
  hostLabelValue,
  normalizeHost,
  TargetSample,
} from '../hosts';
import { collectorHostMap, discoveryQueries, mergeTargetSamples, parseFrames } from '../queries';

const STALE = null;
const sample = (labels: Record<string, string>, up: number | null = 1, lastSeen = 1_000): TargetSample => ({
  labels,
  up: up === null ? undefined : up,
  lastSeen,
});

describe('normalizeHost', () => {
  it.each([
    ['web01:9100', 'web01', 'web01', false],
    ['Web01.Corp.Local:9100', 'web01.corp.local', 'web01', false],
    ['https://user@shop.example.com:8443/metrics?x=1', 'shop.example.com', 'shop', false],
    ['10.0.4.12:9100', '10.0.4.12', '10.0.4.12', true],
    ['[fe80::1]:9100', 'fe80::1', 'fe80::1', true],
    ['fe80::1', 'fe80::1', 'fe80::1', true],
    ['db01.', 'db01', 'db01', false],
  ])('%s', (raw, full, short, isIp) => {
    expect(normalizeHost(raw)).toEqual({ full, short, isIp });
  });

  it('returns undefined for empty input', () => {
    expect(normalizeHost('')).toBeUndefined();
    expect(normalizeHost('   ')).toBeUndefined();
    expect(normalizeHost(undefined)).toBeUndefined();
  });
});

describe('hostLabelValue', () => {
  it('prefers dedicated host labels over instance', () => {
    expect(hostLabelValue({ instance: '10.1.2.3:8080', node: 'worker-1' })).toBe('worker-1');
    expect(hostLabelValue({ instance: '10.1.2.3:8080', hostname: 'h1', node: 'n1' })).toBe('h1');
    expect(hostLabelValue({ instance: 'web01:9100' })).toBe('web01:9100');
  });
});

describe('buildDiscoveredHosts', () => {
  const collectors: CollectorIdentity[] = [
    { id: 'alloy-web01', selfInstances: ['web01.corp.local'] },
    { id: 'db02', attributes: { env: 'prod' } },
    { id: 'edge', attributes: { 'host.name': 'gateway.corp.local' } },
  ];

  it('marks hosts running a registered collector as managed', () => {
    const hosts = buildDiscoveredHosts(
      [sample({ collector_id: 'alloy-web01', job: 'integrations/node_exporter', instance: 'web01' })],
      collectors
    );
    expect(hosts).toHaveLength(1);
    expect(hosts[0]).toMatchObject({ name: 'web01', status: HostStatus.Managed, managedBy: ['alloy-web01'] });
  });

  it('matches by collector id, host attributes and short name', () => {
    const hosts = buildDiscoveredHosts(
      [
        sample({ collector_id: 'alloy-web01', job: 'mysql', instance: 'db02.corp.local:3306' }),
        sample({ collector_id: 'alloy-web01', job: 'snmp', instance: 'gateway' }),
      ],
      collectors
    );
    const byName = Object.fromEntries(hosts.map((h) => [h.name, h]));
    expect(byName['db02.corp.local'].managedBy).toEqual(['db02']);
    expect(byName.gateway.managedBy).toEqual(['edge']);
  });

  it('marks names seen only from outside as unmanaged and bare IPs as unknown', () => {
    const hosts = buildDiscoveredHosts(
      [
        sample({ collector_id: 'alloy-web01', job: 'blackbox', instance: 'https://shop.example.com' }),
        sample({ collector_id: 'alloy-web01', job: 'snmp', instance: '10.0.0.1' }),
      ],
      collectors
    );
    const byName = Object.fromEntries(hosts.map((h) => [h.name, h]));
    expect(byName['shop.example.com'].status).toBe(HostStatus.Unmanaged);
    expect(byName['10.0.0.1'].status).toBe(HostStatus.Unknown);
    // Unmanaged hosts sort first.
    expect(hosts[0].status).toBe(HostStatus.Unmanaged);
  });

  it('merges spellings of the same host and keeps the longest as the name', () => {
    const hosts = buildDiscoveredHosts(
      [
        sample({ collector_id: 'a', job: 'node', instance: 'app01:9100' }),
        sample({ collector_id: 'b', job: 'blackbox', instance: 'http://app01.corp.local/health' }, 0, 2_000),
      ],
      []
    );
    expect(hosts).toHaveLength(1);
    expect(hosts[0]).toMatchObject({
      name: 'app01.corp.local',
      aliases: ['app01'],
      seenBy: ['a', 'b'],
      jobs: ['blackbox', 'node'],
      upCount: 1,
      downCount: 1,
      lastSeen: 2_000,
    });
  });

  it('resolves localhost targets to the scraping collector host', () => {
    const hosts = buildDiscoveredHosts(
      [sample({ collector_id: 'alloy-web01', job: 'redis', instance: 'localhost:9121' })],
      collectors
    );
    expect(hosts[0]).toMatchObject({ name: 'web01.corp.local', status: HostStatus.Managed });
  });

  it('keeps localhost without a collector_id as unknown', () => {
    const hosts = buildDiscoveredHosts([sample({ job: 'redis', instance: 'localhost:9121' })], collectors);
    expect(hosts[0]).toMatchObject({ name: 'localhost', status: HostStatus.Unknown, seenBy: [''] });
    expect(countUnattributedTargets(hosts)).toBe(1);
  });

  it('groups kubernetes pods by node', () => {
    const hosts = buildDiscoveredHosts(
      [
        sample({ collector_id: 'k8s', job: 'pods', instance: '10.42.0.7:8080', node: 'worker-1' }),
        sample({ collector_id: 'k8s', job: 'pods', instance: '10.42.0.9:8080', node: 'worker-1' }),
      ],
      []
    );
    expect(hosts).toHaveLength(1);
    expect(hosts[0]).toMatchObject({ name: 'worker-1', status: HostStatus.Unmanaged });
    expect(hosts[0].targets).toHaveLength(2);
  });

  it('reports targets that stopped reporting', () => {
    const hosts = buildDiscoveredHosts([sample({ collector_id: 'a', job: 'node', instance: 'h1' }, STALE)], []);
    expect(hosts[0].staleCount).toBe(1);
    expect(hosts[0].targets[0].up).toBeUndefined();
  });
});

describe('filterHosts and countByStatus', () => {
  const hosts = buildDiscoveredHosts(
    [
      sample({ collector_id: 'web01', job: 'node', instance: 'web01' }),
      sample({ collector_id: 'web01', job: 'mysql', instance: 'db01:3306' }),
      sample({ collector_id: 'web01', job: 'snmp', instance: '10.0.0.1' }),
    ],
    [{ id: 'web01' }]
  );

  it('counts each status', () => {
    expect(countByStatus(hosts)).toEqual({ managed: 1, unmanaged: 1, unknown: 1 });
  });

  it('filters by status and free text over names, jobs and collectors', () => {
    expect(filterHosts(hosts, { search: '', status: HostStatus.Unmanaged }).map((h) => h.name)).toEqual(['db01']);
    expect(filterHosts(hosts, { search: 'MYSQL' }).map((h) => h.name)).toEqual(['db01']);
    expect(filterHosts(hosts, { search: 'web01' })).toHaveLength(3);
  });
});

describe('queries', () => {
  it('excludes self-monitoring and groups by host labels', () => {
    const q = discoveryQueries('24h');
    expect(q.current).toBe(
      'max by (collector_id, job, instance, hostname, host, node) (up{job!="integrations/alloy", job!~"cfm/network-discovery/.*"})'
    );
    expect(q.lastSeen).toContain('[24h:5m]');
    expect(q.collectorHosts).toContain('alloy_build_info{job="integrations/alloy"}');
  });

  it('parses data frames and merges current state with last seen', () => {
    const frame = (labels: Record<string, string>, value: number) => ({
      schema: {
        fields: [
          { name: 'Time', type: 'time' },
          { name: 'Value', type: 'number', labels },
        ],
      },
      data: { values: [[0], [value]] },
    });
    const a = { collector_id: 'c1', job: 'node', instance: 'h1' };
    const b = { collector_id: 'c1', job: 'node', instance: 'h2' };
    const lastSeen = parseFrames([frame(a, 100), frame(b, 50)]);
    const current = parseFrames([frame(a, 0)]);
    const merged = mergeTargetSamples(lastSeen, current);
    expect(merged).toEqual([
      { labels: a, lastSeen: 100_000, up: 0 },
      { labels: b, lastSeen: 50_000 },
    ]);
  });

  it('skips frames without numbers and maps collectors to their hosts', () => {
    expect(parseFrames([{ schema: { fields: [{ type: 'time' }] } }, {}])).toEqual([]);
    const map = collectorHostMap([
      { labels: { collector_id: 'c1', instance: 'web01' }, value: 1 },
      { labels: { instance: 'orphan' }, value: 1 },
    ]);
    expect([...map.entries()]).toEqual([['c1', ['web01']]]);
  });
});
