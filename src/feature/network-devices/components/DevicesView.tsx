import { css } from '@emotion/css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Alert,
  Button,
  Checkbox,
  Column,
  Combobox,
  ConfirmModal,
  EmptyState,
  Icon,
  IconButton,
  InteractiveTable,
  Input,
  LoadingPlaceholder,
  RadioButtonGroup,
  Stack,
  Tooltip,
  useStyles2,
} from '@grafana/ui';

import { NETWORK_DEVICES_URL } from '../../../constants';
import { canWritePipelines } from '../../common/utils/permissions';
import { DeviceState, DeviceStatus, errorMessage, NetworkDevice, networkApi, networkKeys } from '../api';
import { addressSortKey, countBy, DeviceFilter, filterDevices, formatUptime } from '../utils/devices';
import { dateValue, KIND_LABEL, StateBadge, StatusBadge, TimeAgo } from './common';
import { DeviceDrawer } from './DeviceDrawer';

type StateFilter = NonNullable<DeviceFilter['state']> | 'all';

const DevicesView = () => {
  const styles = useStyles2(getStyles);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canEdit = canWritePipelines();

  const devicesQuery = useQuery({
    queryKey: networkKeys.devices,
    queryFn: networkApi.listDevices,
    refetchInterval: 60_000,
  });
  const scansQuery = useQuery({ queryKey: networkKeys.scans, queryFn: networkApi.listScans });

  const [search, setSearch] = useState('');
  const [state, setState] = useState<StateFilter>('active');
  const [status, setStatus] = useState<DeviceStatus | ''>('');
  const [kind, setKind] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | undefined>();
  const [confirmForget, setConfirmForget] = useState(false);

  const devices = useMemo(() => devicesQuery.data ?? [], [devicesQuery.data]);
  const visible = useMemo(
    () =>
      filterDevices(devices, {
        search,
        state: state === 'all' ? undefined : state,
        status: status || undefined,
        kind: kind || undefined,
      }),
    [devices, search, state, status, kind]
  );
  const stateCounts = useMemo(() => countBy(devices, (d) => d.state), [devices]);
  const kinds = useMemo(() => Object.keys(countBy(devices, (d) => d.kind)).sort(), [devices]);
  const visibleSelected = visible.filter((d) => selected.has(d.address)).map((d) => d.address);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: networkKeys.all });
  const setStateMutation = useMutation({
    mutationFn: ({ addresses, next }: { addresses: string[]; next: DeviceState }) =>
      networkApi.setState(addresses, next),
    onSuccess: () => {
      setSelected(new Set());
      invalidate();
    },
  });
  const forgetMutation = useMutation({
    mutationFn: (addresses: string[]) => networkApi.deleteDevices(addresses),
    onSuccess: () => {
      setSelected(new Set());
      setConfirmForget(false);
      invalidate();
    },
  });

  const toggle = (address: string, on: boolean) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (on) {
        next.add(address);
      } else {
        next.delete(address);
      }
      return next;
    });

  const columns: Array<Column<NetworkDevice>> = useMemo(() => {
    const cols: Array<Column<NetworkDevice>> = [];
    if (canEdit) {
      cols.push({
        id: 'select',
        disableGrow: true,
        header: () => {
          const all = visible.length > 0 && visible.every((d) => selected.has(d.address));
          return (
            <Checkbox
              aria-label="Select all devices"
              value={all}
              indeterminate={!all && visibleSelected.length > 0}
              onChange={() => setSelected(all ? new Set() : new Set(visible.map((d) => d.address)))}
            />
          );
        },
        cell: ({ row: { original } }) => (
          <Checkbox
            aria-label={`Select ${original.address}`}
            value={selected.has(original.address)}
            onChange={(e) => toggle(original.address, e.currentTarget.checked)}
          />
        ),
      });
    }
    cols.push(
      {
        id: 'address',
        header: 'Device',
        sortType: (a, b) => {
          const x = (a.original.sysName || '~' + addressSortKey(a.original.address)).toLowerCase();
          const y = (b.original.sysName || '~' + addressSortKey(b.original.address)).toLowerCase();
          return x < y ? -1 : x > y ? 1 : 0;
        },
        cell: ({ row: { original } }) => (
          <button type="button" className={styles.deviceLink} onClick={() => setOpen(original.address)}>
            <div className={styles.name}>{original.sysName || original.address}</div>
            {original.sysName && <div className={styles.secondary}>{original.address}</div>}
          </button>
        ),
      },
      {
        id: 'kind',
        header: 'Type',
        sortType: 'string',
        cell: ({ row: { original } }) => KIND_LABEL[original.kind] ?? original.kind,
      },
      {
        id: 'vendor',
        header: 'Vendor / model',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <div className={styles.model}>
            <div>{original.vendor || '-'}</div>
            {original.model && (
              <Tooltip content={<pre className={styles.descr}>{original.sysDescr}</pre>}>
                <div className={styles.secondary}>{original.model}</div>
              </Tooltip>
            )}
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <Stack direction="column" gap={0.5} alignItems="flex-start">
            <StatusBadge status={original.status} />
            {original.uptimeSeconds > 0 && original.status === 'responding' && (
              <span className={styles.secondary}>up {formatUptime(original.uptimeSeconds)}</span>
            )}
          </Stack>
        ),
      },
      {
        id: 'state',
        header: 'State',
        sortType: 'string',
        cell: ({ row: { original } }) => <StateBadge state={original.state} />,
      },
      {
        id: 'sysLocation',
        header: 'Location',
        sortType: 'string',
        cell: ({ row: { original } }) => original.sysLocation || '-',
      },
      {
        id: 'scanName',
        header: 'Found by',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <div>
            <div>{original.scanName || '-'}</div>
            <div className={styles.secondary}>
              {original.foundVia ? `neighbor of ${original.foundVia}` : original.collectorId}
            </div>
          </div>
        ),
      },
      {
        id: 'firstSeen',
        header: 'First seen',
        sortType: (a, b) => dateValue(a.original.firstSeen) - dateValue(b.original.firstSeen),
        cell: ({ row: { original } }) => <TimeAgo value={original.firstSeen} />,
      },
      {
        id: 'lastSeen',
        header: 'Last seen',
        sortType: (a, b) => dateValue(a.original.lastSeen) - dateValue(b.original.lastSeen),
        cell: ({ row: { original } }) => <TimeAgo value={original.lastSeen} />,
      },
      {
        id: 'details',
        disableGrow: true,
        cell: ({ row: { original } }) => (
          <IconButton name="angle-right" tooltip="Details" onClick={() => setOpen(original.address)} />
        ),
      }
    );
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styles, canEdit, selected, visible]);

  if (devicesQuery.isLoading) {
    return <LoadingPlaceholder text="Loading devices..." />;
  }
  if (devicesQuery.error) {
    return (
      <Alert severity="error" title="Could not load network devices">
        {errorMessage(devicesQuery.error)}
      </Alert>
    );
  }

  const noScans = (scansQuery.data?.length ?? 0) === 0;
  if (devices.length === 0) {
    return (
      <EmptyState
        variant="call-to-action"
        message={noScans ? 'No discoveries yet' : 'No devices found yet'}
        button={
          canEdit ? (
            <Button icon="plus" onClick={() => navigate(`${NETWORK_DEVICES_URL}/discoveries?new=1`)}>
              {noScans ? 'Create a discovery' : 'View discoveries'}
            </Button>
          ) : undefined
        }
      >
        {noScans
          ? 'A discovery tells one or more collectors which address ranges to poll over SNMP. The devices that answer are listed here, with their vendor, model and neighbors.'
          : 'The collectors report what they find after their first poll. Check the Discoveries tab if nothing shows up after the poll interval.'}
      </EmptyState>
    );
  }

  const stateOptions = [
    { label: `Active (${devices.length - (stateCounts.ignored ?? 0)})`, value: 'active' as const },
    { label: `New (${stateCounts.new ?? 0})`, value: 'new' as const },
    { label: `Acknowledged (${stateCounts.acknowledged ?? 0})`, value: 'acknowledged' as const },
    { label: `Ignored (${stateCounts.ignored ?? 0})`, value: 'ignored' as const },
    { label: `All (${devices.length})`, value: 'all' as const },
  ];

  const busy = setStateMutation.isPending || forgetMutation.isPending;
  const mutationError = setStateMutation.error || forgetMutation.error;

  return (
    <div data-testid="network-devices">
      <Stack direction="row" gap={2} wrap="wrap" alignItems="center">
        <Input
          className={styles.search}
          prefix={<Icon name="search" />}
          placeholder="Search name, address, vendor, location"
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          aria-label="Search network devices"
        />
        <RadioButtonGroup options={stateOptions} value={state} onChange={setState} />
        <div className={styles.combo}>
          <Combobox
            aria-label="Filter by status"
            placeholder="Any status"
            isClearable
            value={status || null}
            options={[
              { label: 'Responding', value: 'responding' },
              { label: 'Not responding', value: 'not_responding' },
              { label: 'Neighbor only', value: 'neighbor_only' },
            ]}
            onChange={(o) => setStatus((o?.value as DeviceStatus) ?? '')}
          />
        </div>
        <div className={styles.combo}>
          <Combobox
            aria-label="Filter by type"
            placeholder="Any type"
            isClearable
            value={kind || null}
            options={kinds.map((k) => ({ label: KIND_LABEL[k] ?? k, value: k }))}
            onChange={(o) => setKind(o?.value ?? '')}
          />
        </div>
      </Stack>

      {canEdit && visibleSelected.length > 0 && (
        <div className={styles.bulk}>
          <span>{visibleSelected.length} selected</span>
          <Button
            size="sm"
            icon="check"
            disabled={busy}
            onClick={() => setStateMutation.mutate({ addresses: visibleSelected, next: 'acknowledged' })}
          >
            Acknowledge
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon="eye-slash"
            disabled={busy}
            onClick={() => setStateMutation.mutate({ addresses: visibleSelected, next: 'ignored' })}
          >
            Ignore
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => setStateMutation.mutate({ addresses: visibleSelected, next: 'new' })}
          >
            Mark as new
          </Button>
          <Button
            size="sm"
            variant="destructive"
            icon="trash-alt"
            disabled={busy}
            onClick={() => setConfirmForget(true)}
          >
            Forget
          </Button>
        </div>
      )}
      {mutationError && (
        <Alert severity="error" title="The change failed">
          {errorMessage(mutationError)}
        </Alert>
      )}

      <div className={styles.body}>
        {visible.length === 0 ? (
          <EmptyState variant="not-found" message="No devices match the filters" />
        ) : (
          <InteractiveTable columns={columns} data={visible} getRowId={(d: NetworkDevice) => d.address} pageSize={50} />
        )}
      </div>

      {open && <DeviceDrawer address={open} onClose={() => setOpen(undefined)} onOpen={setOpen} />}

      <ConfirmModal
        isOpen={confirmForget}
        title="Forget devices"
        body={`Remove ${visibleSelected.length} device(s) and their neighbor records from the inventory?`}
        description="Devices that are still in a discovery range or are still someone's neighbor come back at the next poll, as new. Use Ignore to hide them for good."
        confirmText="Forget"
        onConfirm={() => forgetMutation.mutate(visibleSelected)}
        onDismiss={() => setConfirmForget(false)}
      />
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  search: css({ width: 300 }),
  combo: css({ width: 180 }),
  body: css({ marginTop: theme.spacing(2) }),
  bulk: css({
    display: 'flex',
    gap: theme.spacing(1),
    alignItems: 'center',
    marginTop: theme.spacing(2),
    padding: theme.spacing(1, 2),
    background: theme.colors.background.secondary,
    borderRadius: theme.shape.radius.default,
  }),
  deviceLink: css({
    all: 'unset',
    cursor: 'pointer',
    '&:hover > div:first-child': { textDecoration: 'underline' },
  }),
  name: css({ fontWeight: theme.typography.fontWeightMedium }),
  model: css({ maxWidth: 320 }),
  secondary: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
  descr: css({ whiteSpace: 'pre-wrap', margin: 0, maxWidth: 480, background: 'none', border: 'none' }),
});

export default DevicesView;
