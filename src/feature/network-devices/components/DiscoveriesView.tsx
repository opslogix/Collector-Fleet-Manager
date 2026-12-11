import { css } from '@emotion/css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Alert,
  Badge,
  Button,
  ConfirmModal,
  EmptyState,
  IconButton,
  LinkButton,
  LoadingPlaceholder,
  Stack,
  TextLink,
  useStyles2,
} from '@grafana/ui';

import { UPDATE_CONFIGURATION_URL } from '../../../constants';
import { canWritePipelines } from '../../common/utils/permissions';
import { errorMessage, Scan, networkApi, networkKeys } from '../api';
import { TimeAgo } from './common';
import { DiscoveryForm } from './DiscoveryForm';

const DiscoveriesView = () => {
  const styles = useStyles2(getStyles);
  const queryClient = useQueryClient();
  const canEdit = canWritePipelines();
  const [params, setParams] = useSearchParams();
  const query = useQuery({ queryKey: networkKeys.scans, queryFn: networkApi.listScans, refetchInterval: 60_000 });
  const [editing, setEditing] = useState<Scan | 'new' | undefined>(() => (params.get('new') ? 'new' : undefined));
  const [deleting, setDeleting] = useState<Scan | undefined>();
  const [clearing, setClearing] = useState<Scan | undefined>();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: networkKeys.all });
  const del = useMutation({
    mutationFn: (s: Scan) => networkApi.deleteScan(s.id),
    onSuccess: () => {
      setDeleting(undefined);
      invalidate();
    },
  });
  const clear = useMutation({
    mutationFn: (s: Scan) => networkApi.clearLearned(s.id),
    onSuccess: () => {
      setClearing(undefined);
      invalidate();
    },
  });
  const toggle = useMutation({
    mutationFn: (s: Scan) => networkApi.updateScan(s.id, { ...s.config, enabled: !s.config.enabled }),
    onSuccess: invalidate,
  });

  const closeForm = () => {
    setEditing(undefined);
    if (params.has('new')) {
      params.delete('new');
      setParams(params, { replace: true });
    }
  };

  if (query.isLoading) {
    return <LoadingPlaceholder text="Loading discoveries..." />;
  }
  if (query.error) {
    return (
      <Alert severity="error" title="Could not load discoveries">
        {errorMessage(query.error)}
      </Alert>
    );
  }
  const scans = query.data ?? [];
  const mutationError = del.error || clear.error || toggle.error;

  return (
    <div>
      <Stack direction="row" justifyContent="space-between" alignItems="flex-start">
        <p className={styles.intro}>
          A discovery becomes a remote configuration pipeline for the collectors you choose. They poll the address
          ranges over SNMP (system group, and optionally the LLDP/CDP neighbor tables) and report the answers to this
          plugin, which keeps the device inventory.
        </p>
        {canEdit && (
          <Button icon="plus" onClick={() => setEditing('new')}>
            New discovery
          </Button>
        )}
      </Stack>
      {mutationError && (
        <Alert severity="error" title="The change failed">
          {errorMessage(mutationError)}
        </Alert>
      )}

      {scans.length === 0 ? (
        <EmptyState variant="call-to-action" message="No discoveries yet">
          Create a discovery to start building the network inventory.
        </EmptyState>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Ranges</th>
              <th>Collectors</th>
              <th>SNMP</th>
              <th>Targets</th>
              <th>Devices</th>
              <th>Every</th>
              <th>Updated</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {scans.map((s) => (
              <tr key={s.id}>
                <td>
                  <Stack direction="row" gap={1} alignItems="center">
                    <strong>{s.config.name}</strong>
                    {!s.config.enabled && <Badge color="darkgrey" text="Disabled" />}
                  </Stack>
                  {s.config.description && <div className={styles.secondary}>{s.config.description}</div>}
                  {s.pipelineId && (
                    <TextLink href={`${UPDATE_CONFIGURATION_URL}/${s.pipelineId}`} inline={false} variant="bodySmall">
                      {s.pipelineName}
                    </TextLink>
                  )}
                </td>
                <td className={styles.mono}>
                  {s.config.ranges.slice(0, 3).join(', ')}
                  {s.config.ranges.length > 3 ? ` +${s.config.ranges.length - 3}` : ''}
                </td>
                <td className={styles.mono}>{s.config.matchers.join(', ')}</td>
                <td>
                  v{s.config.version}
                  {s.config.neighbors && (
                    <div className={styles.secondary}>
                      {s.config.followNeighbors ? 'follows neighbors' : 'reads neighbors'}
                    </div>
                  )}
                </td>
                <td>
                  {s.targetCount}
                  {s.learned.length > 0 && <div className={styles.secondary}>{s.learned.length} learned</div>}
                </td>
                <td>
                  {s.devices}
                  {s.devices > 0 && <div className={styles.secondary}>{s.responding} responding</div>}
                </td>
                <td>{s.config.interval}</td>
                <td>
                  <TimeAgo value={s.updatedAt} />
                </td>
                <td>
                  {canEdit && (
                    <Stack direction="row" gap={0.5} justifyContent="flex-end">
                      <IconButton name="pen" tooltip="Edit" onClick={() => setEditing(s)} />
                      <IconButton
                        name={s.config.enabled ? 'pause' : 'play'}
                        tooltip={s.config.enabled ? 'Disable' : 'Enable'}
                        onClick={() => toggle.mutate(s)}
                        disabled={toggle.isPending}
                      />
                      {s.learned.length > 0 && (
                        <IconButton
                          name="history-alt"
                          tooltip="Forget learned addresses"
                          onClick={() => setClearing(s)}
                        />
                      )}
                      <IconButton name="trash-alt" tooltip="Delete" onClick={() => setDeleting(s)} />
                    </Stack>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {scans.length > 0 && (
        <p className={styles.footnote}>
          Devices that do not answer: check that the collector can reach UDP {scans[0].config.port || 161} on them, that
          the SNMP credentials in its environment are right, and look at the collector&apos;s{' '}
          <code>prometheus.exporter.snmp</code> component in the Alloy UI.{' '}
          <LinkButton
            size="sm"
            fill="text"
            href="https://grafana.com/docs/alloy/latest/reference/components/prometheus/prometheus.exporter.snmp/"
            target="_blank"
            icon="external-link-alt"
          >
            SNMP exporter docs
          </LinkButton>
        </p>
      )}

      {editing && <DiscoveryForm scan={editing === 'new' ? undefined : editing} onClose={closeForm} />}

      <ConfirmModal
        isOpen={!!deleting}
        title="Delete discovery"
        body={`Delete discovery ${deleting?.config.name} and its pipeline ${deleting?.pipelineName}?`}
        description="The collectors stop polling. Devices already found stay in the inventory until you forget them."
        confirmText="Delete"
        onConfirm={() => deleting && del.mutate(deleting)}
        onDismiss={() => setDeleting(undefined)}
      />
      <ConfirmModal
        isOpen={!!clearing}
        title="Forget learned addresses"
        body={`Remove the ${clearing?.learned.length} address(es) ${clearing?.config.name} learned from neighbors?`}
        description="Only the configured ranges are polled until neighbors are followed again at the next poll."
        confirmText="Forget"
        confirmVariant="primary"
        onConfirm={() => clearing && clear.mutate(clearing)}
        onDismiss={() => setClearing(undefined)}
      />
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  intro: css({ color: theme.colors.text.secondary, maxWidth: 900 }),
  table: css({
    width: '100%',
    marginTop: theme.spacing(2),
    'th, td': { padding: theme.spacing(1), textAlign: 'left', verticalAlign: 'top' },
    th: { color: theme.colors.text.secondary, fontWeight: theme.typography.fontWeightMedium },
    'tbody tr': { borderTop: `1px solid ${theme.colors.border.weak}` },
  }),
  mono: css({ fontFamily: theme.typography.fontFamilyMonospace, fontSize: theme.typography.bodySmall.fontSize }),
  secondary: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  footnote: css({ color: theme.colors.text.secondary, marginTop: theme.spacing(3) }),
});

export default DiscoveriesView;
