import { css } from '@emotion/css';
import { useQuery } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Alert,
  Badge,
  Button,
  Column,
  EmptyState,
  Icon,
  InteractiveTable,
  Input,
  LoadingPlaceholder,
  RadioButtonGroup,
  Stack,
  useStyles2,
} from '@grafana/ui';

import { errorMessage, Neighbor, NetworkDevice, networkApi, networkKeys } from '../api';
import { dateValue, TimeAgo } from './common';
import { DeviceDrawer } from './DeviceDrawer';

interface Row extends Neighbor {
  id: string;
  deviceName: string;
  /** The neighbor answers SNMP itself. */
  remotePolled: boolean;
}

type Show = 'all' | 'unknown';

/** Every LLDP/CDP link reported by polled devices: a simple map of how the network is cabled. */
const NeighborsView = () => {
  const styles = useStyles2(getStyles);
  const neighbors = useQuery({
    queryKey: networkKeys.neighbors,
    queryFn: networkApi.listNeighbors,
    refetchInterval: 60_000,
  });
  const devices = useQuery({ queryKey: networkKeys.devices, queryFn: networkApi.listDevices });
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<string | undefined>();

  const rows: Row[] = useMemo(() => {
    const names = new Map<string, NetworkDevice>((devices.data ?? []).map((d) => [d.address, d]));
    return (neighbors.data ?? []).map((n, i) => ({
      ...n,
      id: `${i}`,
      deviceName: names.get(n.deviceAddress)?.sysName || n.deviceAddress,
      remotePolled: names.get(n.remoteAddress)?.status === 'responding',
    }));
  }, [neighbors.data, devices.data]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (show === 'unknown' && r.remotePolled) {
        return false;
      }
      if (!q) {
        return true;
      }
      return [r.deviceName, r.deviceAddress, r.localPort, r.remoteName, r.remotePort, r.remoteAddress, r.remotePlatform]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(q));
    });
  }, [rows, search, show]);

  const columns: Array<Column<Row>> = useMemo(
    () => [
      {
        id: 'deviceName',
        header: 'Device',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <Button size="sm" fill="text" variant="secondary" onClick={() => setOpen(original.deviceAddress)}>
            {original.deviceName}
          </Button>
        ),
      },
      { id: 'localPort', header: 'Local port', sortType: 'string' },
      {
        id: 'remoteName',
        header: 'Neighbor',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <div>
            <div>{original.remoteName || original.remoteChassis || '-'}</div>
            {original.remotePlatform && <div className={styles.secondary}>{original.remotePlatform}</div>}
          </div>
        ),
      },
      { id: 'remotePort', header: 'Remote port', sortType: 'string' },
      {
        id: 'remoteAddress',
        header: 'Address',
        sortType: 'string',
        cell: ({ row: { original } }) =>
          original.remoteAddress && original.remoteKnown ? (
            <Button size="sm" fill="text" variant="secondary" onClick={() => setOpen(original.remoteAddress)}>
              {original.remoteAddress}
            </Button>
          ) : (
            original.remoteAddress || '-'
          ),
      },
      {
        id: 'protocol',
        header: 'Via',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <Badge color={original.protocol === 'cdp' ? 'orange' : 'blue'} text={original.protocol.toUpperCase()} />
        ),
      },
      {
        id: 'lastSeen',
        header: 'Last seen',
        sortType: (a, b) => dateValue(a.original.lastSeen) - dateValue(b.original.lastSeen),
        cell: ({ row: { original } }) => <TimeAgo value={original.lastSeen} />,
      },
    ],
    [styles]
  );

  if (neighbors.isLoading) {
    return <LoadingPlaceholder text="Loading neighbors..." />;
  }
  if (neighbors.error) {
    return (
      <Alert severity="error" title="Could not load neighbors">
        {errorMessage(neighbors.error)}
      </Alert>
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState variant="call-to-action" message="No neighbors reported">
        Neighbors come from the LLDP and CDP tables of polled devices. Turn on &quot;Read LLDP/CDP neighbors&quot; in a
        discovery, and make sure the devices run LLDP or CDP.
      </EmptyState>
    );
  }

  const unknown = rows.filter((r) => !r.remotePolled).length;
  return (
    <div>
      <Stack direction="row" gap={2} alignItems="center" wrap="wrap">
        <Input
          className={styles.search}
          prefix={<Icon name="search" />}
          placeholder="Search devices, ports, neighbors"
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          aria-label="Search neighbors"
        />
        <RadioButtonGroup
          options={[
            { label: `All links (${rows.length})`, value: 'all' as const },
            { label: `Neighbor not answering SNMP (${unknown})`, value: 'unknown' as const },
          ]}
          value={show}
          onChange={setShow}
        />
      </Stack>
      <div className={styles.body}>
        <InteractiveTable columns={columns} data={visible} getRowId={(r: Row) => r.id} pageSize={100} />
      </div>
      {open && <DeviceDrawer address={open} onClose={() => setOpen(undefined)} onOpen={setOpen} />}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  search: css({ width: 300 }),
  body: css({ marginTop: theme.spacing(2) }),
  secondary: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
});

export default NeighborsView;
