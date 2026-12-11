import { css } from '@emotion/css';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Alert,
  Badge,
  BadgeColor,
  Column,
  EmptyState,
  Icon,
  InteractiveTable,
  Input,
  LinkButton,
  LoadingPlaceholder,
  RadioButtonGroup,
  Stack,
  TextLink,
  Tooltip,
  useStyles2,
} from '@grafana/ui';

import { CONFIG_PAGE_URL, FLEET_INVENTORY_URL } from '../../constants';
import { useAppContext } from '../app/AppContext';
import { COLLECTOR_ID_PARAM } from '../collector-list/constants';
import { formatFullDate, formatTimeAgo } from '../collector-list/utils/collector';
import { isFleetAdmin } from '../common/utils/permissions';
import { useDiscoveredHosts } from './hooks/useDiscoveredHosts';
import {
  countByStatus,
  countUnattributedTargets,
  DiscoveredHost,
  DiscoveredTarget,
  filterHosts,
  HostStatus,
} from './utils/hosts';
import { DEFAULT_WINDOW, WINDOWS, WindowValue } from './utils/queries';

const STATUS_META: Record<HostStatus, { text: string; color: BadgeColor; tooltip: string }> = {
  [HostStatus.Managed]: {
    text: 'Managed',
    color: 'green',
    tooltip: 'A collector registered in the Inventory runs on this host.',
  },
  [HostStatus.Unmanaged]: {
    text: 'Unmanaged',
    color: 'orange',
    tooltip: 'Only seen from the outside by another collector. No collector of its own is registered for it.',
  },
  [HostStatus.Unknown]: {
    text: 'Unknown',
    color: 'darkgrey',
    tooltip: 'Only an IP address or no host name is known, so it cannot be matched to a collector reliably.',
  },
};

const NO_COLLECTOR = '(no collector_id)';

function collectorUrl(id: string): string {
  return `${FLEET_INVENTORY_URL}?${COLLECTOR_ID_PARAM}=${encodeURIComponent(id)}`;
}

function CollectorLinks({ ids }: { ids: string[] }) {
  if (ids.length === 0) {
    return <span>-</span>;
  }
  return (
    <Stack direction="row" gap={1} wrap="wrap">
      {ids.map((id) =>
        id ? (
          <TextLink key={id} href={collectorUrl(id)} inline={false}>
            {id}
          </TextLink>
        ) : (
          <Tooltip
            key="none"
            content="These series carry no collector_id label, so the collector that found them is unknown."
          >
            <span>{NO_COLLECTOR}</span>
          </Tooltip>
        )
      )}
    </Stack>
  );
}

function TimeAgo({ ms }: { ms?: number }) {
  if (!ms) {
    return <span>-</span>;
  }
  const date = new Date(ms);
  return (
    <Tooltip content={formatFullDate(date) ?? ''}>
      <span>{formatTimeAgo(date)}</span>
    </Tooltip>
  );
}

function TargetHealth({ host }: { host: DiscoveredHost }) {
  const total = host.targets.length;
  const color: BadgeColor = host.downCount > 0 ? 'red' : host.staleCount > 0 ? 'orange' : 'green';
  const parts = [`${host.upCount} up`];
  if (host.downCount) {
    parts.push(`${host.downCount} down`);
  }
  if (host.staleCount) {
    parts.push(`${host.staleCount} not reporting`);
  }
  return (
    <Tooltip content={parts.join(', ')}>
      <span>
        <Badge color={color} text={`${host.upCount}/${total} up`} />
      </span>
    </Tooltip>
  );
}

function TargetState({ target }: { target: DiscoveredTarget }) {
  if (target.up === undefined) {
    return <Badge color="orange" text="Not reporting" />;
  }
  return target.up ? <Badge color="green" text="Up" /> : <Badge color="red" text="Down" />;
}

function TargetsTable({ host }: { host: DiscoveredHost }) {
  const styles = useStyles2(getStyles);
  return (
    <table className={styles.targets}>
      <thead>
        <tr>
          <th>Job</th>
          <th>Instance</th>
          <th>Found by</th>
          <th>State</th>
          <th>Last seen</th>
        </tr>
      </thead>
      <tbody>
        {host.targets.map((t, i) => (
          <tr key={`${t.collectorId}|${t.job}|${t.instance}|${i}`}>
            <td>{t.job || '-'}</td>
            <td>{t.instance || '-'}</td>
            <td>
              <CollectorLinks ids={[t.collectorId]} />
            </td>
            <td>
              <TargetState target={t} />
            </td>
            <td>
              <TimeAgo ms={t.lastSeen} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DatasourceMissing() {
  return (
    <Alert severity="info" title="Metrics data source not set">
      <p>
        Discovered hosts are read from the <code>up</code> series in the Prometheus data source chosen on the plugin
        configuration page. Every target your collectors scrape shows up there.
      </p>
      {isFleetAdmin() ? (
        <LinkButton href={CONFIG_PAGE_URL} variant="secondary" icon="cog" size="sm">
          Go to plugin settings
        </LinkButton>
      ) : (
        <span>An administrator needs to set this up.</span>
      )}
    </Alert>
  );
}

function UnattributedWarning({ count }: { count: number }) {
  return (
    <Alert severity="warning" title={`${count} target${count === 1 ? '' : 's'} without a collector_id label`}>
      These series do not say which collector found them, so their hosts are listed under <code>{NO_COLLECTOR}</code>.
      The built-in templates add the label already. In pipelines you wrote yourself, add this line to each{' '}
      <code>prometheus.remote_write</code> block:
      <pre className={css({ marginTop: 8, marginBottom: 0 })}>
        external_labels = {'{'}&quot;collector_id&quot; = sys.env(&quot;FLEET_COLLECTOR_ID&quot;){'}'}
      </pre>
    </Alert>
  );
}

const DiscoveredHosts = () => {
  const styles = useStyles2(getStyles);
  const { jsonData } = useAppContext();
  const datasourceUid = jsonData.metricsDatasourceUid;
  const [windowValue, setWindowValue] = useState<WindowValue>(DEFAULT_WINDOW);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<HostStatus | 'all'>('all');
  const query = useDiscoveredHosts(datasourceUid, windowValue);

  const hosts = useMemo(() => query.data?.hosts ?? [], [query.data]);
  const counts = useMemo(() => countByStatus(hosts), [hosts]);
  const unattributed = useMemo(() => countUnattributedTargets(hosts), [hosts]);
  const visible = useMemo(
    () => filterHosts(hosts, { search, status: status === 'all' ? undefined : status }),
    [hosts, search, status]
  );

  const columns: Array<Column<DiscoveredHost>> = useMemo(
    () => [
      {
        id: 'name',
        header: 'Host',
        sortType: 'string',
        cell: ({ row: { original } }) => (
          <div>
            <div className={styles.hostName}>{original.name || '(unknown host)'}</div>
            {original.aliases.length > 0 && <div className={styles.secondary}>also: {original.aliases.join(', ')}</div>}
          </div>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        sortType: 'string',
        cell: ({ row: { original } }) => {
          const meta = STATUS_META[original.status];
          return (
            <Stack direction="column" gap={0.5} alignItems="flex-start">
              <Tooltip content={meta.tooltip}>
                <span>
                  <Badge color={meta.color} text={meta.text} />
                </span>
              </Tooltip>
              {original.managedBy.length > 0 && <CollectorLinks ids={original.managedBy} />}
            </Stack>
          );
        },
      },
      {
        id: 'seenBy',
        header: 'Seen by',
        cell: ({ row: { original } }) => <CollectorLinks ids={original.seenBy} />,
      },
      {
        id: 'jobs',
        header: 'Jobs',
        cell: ({ row: { original } }) => (
          <Stack direction="row" gap={0.5} wrap="wrap">
            {original.jobs.map((j) => (
              <Badge key={j} color="blue" text={j} />
            ))}
          </Stack>
        ),
      },
      {
        id: 'targets',
        header: 'Targets',
        cell: ({ row: { original } }) => <TargetHealth host={original} />,
      },
      {
        id: 'lastSeen',
        header: 'Last seen',
        sortType: 'number',
        cell: ({ row: { original } }) => <TimeAgo ms={original.lastSeen} />,
      },
    ],
    [styles]
  );

  if (!datasourceUid) {
    return <DatasourceMissing />;
  }

  const statusOptions = [
    { label: `All (${hosts.length})`, value: 'all' as const },
    { label: `Unmanaged (${counts.unmanaged})`, value: HostStatus.Unmanaged },
    { label: `Unknown (${counts.unknown})`, value: HostStatus.Unknown },
    { label: `Managed (${counts.managed})`, value: HostStatus.Managed },
  ];

  return (
    <div data-testid="discovered-hosts">
      <p className={styles.intro}>
        Hosts behind the targets your collectors scrape, taken from the <code>up</code> series in the metrics data
        source. A host is <strong>managed</strong> when a collector in the Inventory runs on it, and{' '}
        <strong>unmanaged</strong> when other collectors only see it from the outside.
      </p>

      <Stack direction="row" gap={2} wrap="wrap" alignItems="center" justifyContent="space-between">
        <Stack direction="row" gap={2} wrap="wrap" alignItems="center">
          <Input
            className={styles.search}
            prefix={<Icon name="search" />}
            placeholder="Search hosts, jobs, collectors"
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            aria-label="Search discovered hosts"
          />
          <RadioButtonGroup options={statusOptions} value={status} onChange={setStatus} />
        </Stack>
        <RadioButtonGroup
          options={WINDOWS.map((w) => ({ label: w.label, value: w.value }))}
          value={windowValue}
          onChange={setWindowValue}
        />
      </Stack>

      <div className={styles.body}>
        {query.isLoading ? (
          <LoadingPlaceholder text="Looking for hosts..." />
        ) : query.error ? (
          <Alert severity="error" title="Could not load discovered hosts">
            {query.error instanceof Error ? query.error.message : String(query.error)}
          </Alert>
        ) : (
          <>
            {unattributed > 0 && <UnattributedWarning count={unattributed} />}
            {hosts.length === 0 ? (
              <EmptyState variant="call-to-action" message="No scrape targets found">
                No <code>up</code> series other than the collectors&apos; self-monitoring were found in the selected
                window. Roll out a pipeline that scrapes something, such as one of the built-in templates, and its
                targets appear here.
              </EmptyState>
            ) : visible.length === 0 ? (
              <EmptyState variant="not-found" message="No hosts match the filters" />
            ) : (
              <InteractiveTable
                columns={columns}
                data={visible}
                getRowId={(h: DiscoveredHost) => h.key}
                renderExpandedRow={(h: DiscoveredHost) => <TargetsTable host={h} />}
                pageSize={50}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  intro: css({
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing(2),
  }),
  search: css({
    width: 320,
  }),
  body: css({
    marginTop: theme.spacing(2),
  }),
  hostName: css({
    fontWeight: theme.typography.fontWeightMedium,
  }),
  secondary: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  targets: css({
    width: '100%',
    margin: theme.spacing(1, 0),
    'th, td': {
      padding: theme.spacing(0.5, 1),
      textAlign: 'left',
      verticalAlign: 'middle',
    },
    th: {
      color: theme.colors.text.secondary,
      fontWeight: theme.typography.fontWeightMedium,
    },
    'tbody tr': {
      borderTop: `1px solid ${theme.colors.border.weak}`,
    },
  }),
});

export default DiscoveredHosts;
