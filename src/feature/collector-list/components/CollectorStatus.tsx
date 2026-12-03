import { css, keyframes } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2, IconName } from '@grafana/data';
import { Icon, Stack, Tooltip, useStyles2, useTheme2 } from '@grafana/ui';

import { RemoteConfigStatuses } from '../../../gen/collector/v2/collector_pb';

export type StatusKind =
  'applying' | 'unresponsive' | 'inactive' | 'configError' | 'warning' | 'error' | 'healthy' | 'unavailable';

interface Props {
  /** Health status from the server: '', 'healthy', 'warning' or 'error'. */
  healthStatus?: string;
  /** Last reported remote configuration status. */
  remoteConfigStatus?: RemoteConfigStatuses | null;
  markedInactive?: boolean;
  /** A configuration rollout is in flight (detail view only). */
  isApplying?: boolean;
  /** The in-flight rollout is taking longer than expected. */
  isRolloutStale?: boolean;
  /** Show the text label next to the icon (detail header) rather than the icon alone (table). */
  showLabel?: boolean;
}

/** Which status to show, in priority order. Exported for tests. */
export function getStatusKind({
  healthStatus,
  remoteConfigStatus,
  markedInactive,
  isApplying,
  isRolloutStale,
}: Omit<Props, 'showLabel'>): StatusKind {
  if (isApplying || remoteConfigStatus === RemoteConfigStatuses.RemoteConfigStatuses_APPLYING) {
    return isRolloutStale ? 'unresponsive' : 'applying';
  }
  if (markedInactive) {
    return 'inactive';
  }
  if (remoteConfigStatus === RemoteConfigStatuses.RemoteConfigStatuses_FAILED) {
    return 'configError';
  }
  switch (healthStatus) {
    case 'warning':
      return 'warning';
    case 'error':
      return 'error';
    case 'healthy':
      return 'healthy';
    default:
      return 'unavailable';
  }
}

export function CollectorStatus({ showLabel = false, ...props }: Props) {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);
  const kind = getStatusKind(props);

  const spec: Record<
    StatusKind,
    { icon: IconName; color?: string; label: string; tooltip: string | React.ReactElement }
  > = {
    applying: {
      icon: 'spinner',
      label: 'Applying',
      tooltip: 'A new configuration is on its way to this collector.',
    },
    unresponsive: {
      icon: 'exclamation-triangle',
      color: theme.colors.warning.text,
      label: 'Unresponsive',
      tooltip:
        'The new configuration still has not landed. Check whether the collector is running and able to load it.',
    },
    inactive: {
      icon: 'pause-circle',
      color: theme.colors.text.secondary,
      label: 'Inactive',
      tooltip: (
        <div>
          No <code>GetConfig</code> poll has arrived from this collector in a long while, which usually means it is
          offline. Inactive collectors do not use up your collector quota.
        </div>
      ),
    },
    configError: {
      icon: 'exclamation-circle',
      color: theme.colors.error.text,
      label: 'Configuration Error',
      tooltip: showLabel
        ? 'The collector rejected its configuration. The Configuration tab lists the errors.'
        : 'The collector rejected its configuration. Open the collector to find out why.',
    },
    warning: {
      icon: 'exclamation-circle',
      color: theme.colors.warning.text,
      label: 'Warning',
      tooltip: showLabel ? (
        <div>
          Something is wrong with this collector: its last <code>GetConfig</code> poll is overdue.
        </div>
      ) : (
        <div>Something is wrong with this collector. Select its row to inspect its health.</div>
      ),
    },
    error: {
      icon: 'exclamation-circle',
      color: theme.colors.error.text,
      label: 'Error',
      tooltip: showLabel
        ? 'Something is wrong with this collector. The errors are listed below.'
        : 'Something is wrong with this collector. Select its row to inspect its health.',
    },
    healthy: {
      icon: 'check-circle',
      color: theme.colors.success.text,
      label: 'Healthy',
      tooltip: 'All good: the collector is running with no reported errors.',
    },
    unavailable: {
      icon: 'minus-circle',
      label: 'Unavailable',
      tooltip: 'No status yet: the collector has not sent a report.',
    },
  };

  const { icon, color, label, tooltip } = spec[kind];
  return (
    <Stack alignItems="center" direction="row" gap={1}>
      <Tooltip content={tooltip}>
        <Icon
          aria-label={label}
          name={icon}
          className={kind === 'applying' ? styles.spin : kind === 'unavailable' ? styles.muted : undefined}
          style={color ? { color } : undefined}
          data-testid={`collector-status-${kind}`}
        />
      </Tooltip>
      {showLabel && <span className={styles.label}>{label}</span>}
    </Stack>
  );
}

const spin = keyframes({ from: { transform: 'rotate(0deg)' }, to: { transform: 'rotate(360deg)' } });

const getStyles = (theme: GrafanaTheme2) => ({
  label: css({ color: theme.colors.text.primary }),
  spin: css({ animation: `${spin} 1s linear infinite` }),
  muted: css({ opacity: 0.6 }),
});
