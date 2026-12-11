import { NetworkDevice } from '../../api';
import {
  addressSortKey,
  DEFAULT_SCAN,
  filterDevices,
  formatUptime,
  requiredEnv,
  SCAN_NAME_PATTERN,
  splitLines,
  splitList,
  toScanName,
} from '../devices';

function device(over: Partial<NetworkDevice>): NetworkDevice {
  return {
    address: '10.0.0.1',
    sysName: '',
    sysDescr: '',
    sysObjectId: '',
    sysLocation: '',
    sysContact: '',
    uptimeSeconds: 0,
    vendor: '',
    kind: 'unknown',
    model: '',
    scanId: 1,
    scanName: 'hq',
    collectorId: 'edge-1',
    foundVia: '',
    snmpOk: true,
    status: 'responding',
    state: 'new',
    firstSeen: '',
    lastSeen: '',
    neighborCount: 0,
    ...over,
  };
}

describe('network device helpers', () => {
  it('splits address lists and matcher lines', () => {
    expect(splitList(' 10.0.0.0/24,10.0.1.1\n\n10.0.2.1-5 ; 10.0.3.3 ')).toEqual([
      '10.0.0.0/24',
      '10.0.1.1',
      '10.0.2.1-5',
      '10.0.3.3',
    ]);
    expect(splitLines('collector.ID="a"\n  site=~"ams|rtm"  \n')).toEqual(['collector.ID="a"', 'site=~"ams|rtm"']);
  });

  it('formats uptime', () => {
    expect(formatUptime(0)).toBe('');
    expect(formatUptime(59)).toBe('0m');
    expect(formatUptime(3 * 3600 + 4 * 60)).toBe('3h 4m');
    expect(formatUptime(12 * 86400 + 3 * 3600)).toBe('12d 3h');
  });

  it('sorts IPv4 addresses numerically', () => {
    const list = ['10.0.0.10', '10.0.0.9', '9.1.1.1'].sort((a, b) => (addressSortKey(a) < addressSortKey(b) ? -1 : 1));
    expect(list).toEqual(['9.1.1.1', '10.0.0.9', '10.0.0.10']);
  });

  it('filters devices by state, status, kind and text', () => {
    const devices = [
      device({ address: '10.0.0.1', sysName: 'core-sw1', vendor: 'Cisco', kind: 'switch' }),
      device({ address: '10.0.0.2', state: 'ignored', kind: 'printer' }),
      device({ address: '10.0.0.3', status: 'neighbor_only', snmpOk: false, foundVia: 'core-sw1' }),
    ];
    expect(filterDevices(devices, { state: 'active' }).map((d) => d.address)).toEqual(['10.0.0.1', '10.0.0.3']);
    expect(filterDevices(devices, { state: 'ignored' }).map((d) => d.address)).toEqual(['10.0.0.2']);
    expect(filterDevices(devices, { status: 'neighbor_only' }).map((d) => d.address)).toEqual(['10.0.0.3']);
    expect(filterDevices(devices, { kind: 'switch' }).map((d) => d.address)).toEqual(['10.0.0.1']);
    expect(filterDevices(devices, { search: 'CISCO' }).map((d) => d.address)).toEqual(['10.0.0.1']);
    expect(filterDevices(devices, { search: 'core-sw1' }).map((d) => d.address)).toEqual(['10.0.0.1', '10.0.0.3']);
  });

  it('derives valid discovery names', () => {
    expect(toScanName('Head office (AMS)')).toBe('head_office_ams');
    expect(toScanName('2nd floor')).toBe('_2nd_floor');
    expect(SCAN_NAME_PATTERN.test(toScanName('x'.repeat(60)))).toBe(true);
    expect(SCAN_NAME_PATTERN.test('head office')).toBe(false);
  });

  it('lists the environment a collector needs', () => {
    expect(requiredEnv(DEFAULT_SCAN)).toEqual(['SNMP_COMMUNITY', 'FLEET_API_TOKEN', 'FLEET_COLLECTOR_ID']);
    expect(requiredEnv({ ...DEFAULT_SCAN, version: '3', securityLevel: 'authNoPriv', sendMetrics: true })).toEqual([
      'SNMP_USERNAME',
      'SNMP_AUTH_PASSWORD',
      'FLEET_API_TOKEN',
      'FLEET_COLLECTOR_ID',
      'FLEET_RW_API_KEY',
    ]);
  });
});
