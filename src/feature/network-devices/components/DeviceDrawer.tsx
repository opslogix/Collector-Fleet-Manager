import { css } from '@emotion/css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Badge, Button, Drawer, LoadingPlaceholder, Stack, useStyles2 } from '@grafana/ui';

import { canWritePipelines } from '../../common/utils/permissions';
import { DeviceState, errorMessage, Neighbor, networkApi, networkKeys } from '../api';
import { formatUptime } from '../utils/devices';
import { KIND_LABEL, StateBadge, StatusBadge, TimeAgo } from './common';

interface Props {
  address: string;
  onClose: () => void;
  /** Opens another device, for neighbors that are in the inventory. */
  onOpen: (address: string) => void;
}

export function DeviceDrawer({ address, onClose, onOpen }: Props) {
  const styles = useStyles2(getStyles);
  const queryClient = useQueryClient();
  const canEdit = canWritePipelines();
  const query = useQuery({ queryKey: networkKeys.device(address), queryFn: () => networkApi.getDevice(address) });
  const mutation = useMutation({
    mutationFn: (state: DeviceState) => networkApi.setState([address], state),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: networkKeys.all }),
  });

  const d = query.data?.device;
  const title = d?.sysName || address;

  return (
    <Drawer title={title} subtitle={d?.sysName ? address : undefined} onClose={onClose} size="md">
      {query.isLoading ? (
        <LoadingPlaceholder text="Loading device..." />
      ) : query.error || !d ? (
        <Alert severity="error" title="Could not load the device">
          {errorMessage(query.error)}
        </Alert>
      ) : (
        <Stack direction="column" gap={3}>
          <Stack direction="row" gap={1} alignItems="center" wrap="wrap">
            <StatusBadge status={d.status} />
            <StateBadge state={d.state} />
            {d.kind !== 'unknown' && <Badge color="purple" text={KIND_LABEL[d.kind] ?? d.kind} />}
            {canEdit && (
              <div className={styles.actions}>
                {d.state !== 'acknowledged' && (
                  <Button
                    size="sm"
                    icon="check"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate('acknowledged')}
                  >
                    Acknowledge
                  </Button>
                )}
                {d.state !== 'ignored' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="eye-slash"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate('ignored')}
                  >
                    Ignore
                  </Button>
                )}
                {d.state === 'ignored' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={mutation.isPending}
                    onClick={() => mutation.mutate('new')}
                  >
                    Stop ignoring
                  </Button>
                )}
              </div>
            )}
          </Stack>
          {mutation.error && (
            <Alert severity="error" title="The change failed">
              {errorMessage(mutation.error)}
            </Alert>
          )}

          <table className={styles.facts}>
            <tbody>
              <Fact
                label="Vendor"
                value={d.vendor ? `${d.vendor}${d.enterpriseNumber ? ` (enterprise ${d.enterpriseNumber})` : ''}` : ''}
              />
              <Fact label="System description" value={d.sysDescr} pre />
              <Fact label="sysObjectID" value={d.sysObjectId} mono />
              <Fact label="Location" value={d.sysLocation} />
              <Fact label="Contact" value={d.sysContact} />
              <Fact label="Uptime" value={d.status === 'responding' ? formatUptime(d.uptimeSeconds) : ''} />
              <Fact label="Discovery" value={d.scanName} />
              <Fact label="Polled by collector" value={d.collectorId} mono />
              <Fact label="Found as neighbor of" value={d.foundVia} />
              <tr>
                <th>First seen</th>
                <td>
                  <TimeAgo value={d.firstSeen} />
                </td>
              </tr>
              <tr>
                <th>Last seen</th>
                <td>
                  <TimeAgo value={d.lastSeen} />
                </td>
              </tr>
              <tr>
                <th>Last answered SNMP</th>
                <td>
                  <TimeAgo value={d.lastPolled} />
                </td>
              </tr>
            </tbody>
          </table>

          <div>
            <h4>Neighbors ({query.data?.neighbors.length ?? 0})</h4>
            {(query.data?.neighbors.length ?? 0) === 0 ? (
              <p className={styles.secondary}>
                {d.snmpOk
                  ? 'No LLDP or CDP neighbors reported. Neighbor polling may be off for this discovery, or the device does not run LLDP/CDP.'
                  : 'This device has not answered SNMP, so its neighbor tables are unknown.'}
              </p>
            ) : (
              <NeighborTable neighbors={query.data!.neighbors} onOpen={onOpen} />
            )}
          </div>
        </Stack>
      )}
    </Drawer>
  );
}

function Fact({ label, value, pre, mono }: { label: string; value?: string; pre?: boolean; mono?: boolean }) {
  const styles = useStyles2(getStyles);
  if (!value) {
    return null;
  }
  return (
    <tr>
      <th>{label}</th>
      <td>{pre ? <pre className={styles.pre}>{value}</pre> : mono ? <code>{value}</code> : value}</td>
    </tr>
  );
}

export function NeighborTable({
  neighbors,
  onOpen,
  showDevice,
}: {
  neighbors: Neighbor[];
  onOpen?: (address: string) => void;
  showDevice?: boolean;
}) {
  const styles = useStyles2(getStyles);
  return (
    <table className={styles.neighbors}>
      <thead>
        <tr>
          {showDevice && <th>Device</th>}
          <th>Local port</th>
          <th>Neighbor</th>
          <th>Remote port</th>
          <th>Address</th>
          <th>Via</th>
        </tr>
      </thead>
      <tbody>
        {neighbors.map((n) => (
          <tr key={`${n.deviceAddress}|${n.protocol}|${n.remoteName}|${n.localPort}|${n.remotePort}`}>
            {showDevice && <td>{n.deviceAddress}</td>}
            <td>{n.localPort || '-'}</td>
            <td>
              <div>{n.remoteName || n.remoteChassis || '-'}</div>
              {n.remotePlatform && <div className={styles.secondary}>{n.remotePlatform}</div>}
            </td>
            <td>{n.remotePort || '-'}</td>
            <td>
              {n.remoteAddress && n.remoteKnown && onOpen ? (
                <Button size="sm" variant="secondary" fill="text" onClick={() => onOpen(n.remoteAddress)}>
                  {n.remoteAddress}
                </Button>
              ) : (
                n.remoteAddress || '-'
              )}
            </td>
            <td>
              <Badge color={n.protocol === 'cdp' ? 'orange' : 'blue'} text={n.protocol.toUpperCase()} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  actions: css({ display: 'flex', gap: theme.spacing(1), marginLeft: 'auto' }),
  facts: css({
    width: '100%',
    th: {
      width: 200,
      color: theme.colors.text.secondary,
      fontWeight: theme.typography.fontWeightRegular,
      verticalAlign: 'top',
      padding: theme.spacing(0.5, 2, 0.5, 0),
    },
    td: { padding: theme.spacing(0.5, 0), wordBreak: 'break-word' },
  }),
  pre: css({ whiteSpace: 'pre-wrap', margin: 0, padding: 0, background: 'none', border: 'none', fontSize: 'inherit' }),
  secondary: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  neighbors: css({
    width: '100%',
    'th, td': { padding: theme.spacing(0.5, 1), textAlign: 'left', verticalAlign: 'middle' },
    th: { color: theme.colors.text.secondary, fontWeight: theme.typography.fontWeightMedium },
    'tbody tr': { borderTop: `1px solid ${theme.colors.border.weak}` },
  }),
});
