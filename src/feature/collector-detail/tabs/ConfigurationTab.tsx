import { css } from '@emotion/css';
import { useQuery } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Card, CodeEditor, Icon, LoadingPlaceholder, RadioButtonGroup, Stack, Tooltip, useStyles2 } from '@grafana/ui';

import { queryKeys } from '../../../api/keys';
import { errorMessage } from '../../../api/queryClient';
import { fleetClient } from '../../../api/transport';
import { useCollectorDetail } from '../CollectorDetailContext';
import { ConfigurationBanner } from '../components/ConfigurationBanner';
import { ConnectedPipelines } from '../components/ConnectedPipelines';
import {
  ConfigView,
  getConfigurationBannerModel,
  getConfigurationViewModel,
  splitErrorMessage,
} from '../utils/remoteConfigStatus';

export function ConfigurationTab() {
  const styles = useStyles2(getStyles);
  const detail = useCollectorDetail();
  const { collectorId, serverConfig, effectiveConfig, status, isOtel } = detail;

  const pipelines = useQuery({
    queryKey: queryKeys.matchingPipelines({ collectorId }),
    queryFn: () => fleetClient.listAssignedPipelines({ collectorId, enabled: true }),
  });

  const errors = useMemo(() => (isOtel ? [] : splitErrorMessage(detail.errorMessage)), [isOtel, detail.errorMessage]);

  const viewModel = useMemo(
    () =>
      isOtel
        ? {
            options: [{ label: 'Remote configuration', value: 'server' as const }],
            defaultView: 'server' as const,
            effectiveText: '',
            serverText: 'Remote configuration assembled for this collector from its matching pipelines.',
          }
        : getConfigurationViewModel({ serverConfig, effectiveConfig, status }),
    [isOtel, serverConfig, effectiveConfig, status]
  );

  const [selectedView, setView] = useState<ConfigView>(viewModel.defaultView);
  // Fall back to the default when the selected view is no longer offered (e.g. after a rollout).
  const view = viewModel.options.some((o) => o.value === selectedView) ? selectedView : viewModel.defaultView;

  const banner = isOtel
    ? null
    : getConfigurationBannerModel({
        serverConfig,
        effectiveConfig,
        status,
        errors,
        isRolloutStale: detail.isRolloutStale,
        serverConfigError: detail.serverConfigError,
        serverConfigErrorMessage: detail.serverConfigError ? errorMessage(detail.serverConfigError) : undefined,
      });

  const description = view === 'server' ? viewModel.serverText : viewModel.effectiveText;
  const shownConfig = view === 'effective' ? effectiveConfig : (serverConfig ?? '');
  const hasAnyConfig = Boolean(serverConfig || effectiveConfig);

  return (
    <Stack direction="column" gap={2}>
      <h3 className={styles.title}>Collector configuration</h3>
      <Card className={styles.card} noMargin>
        <Card.Description>
          <span className={styles.muted}>
            Below is the remote configuration loaded by the collector, in <strong>read-only</strong> form. While a newer
            server version is waiting to be picked up, or has been rejected, you can switch to it as well. Edits are
            made in the connected pipelines.
          </span>
        </Card.Description>
      </Card>

      {(detail.state !== undefined || detail.serverConfigError) && (
        <ConfigurationBanner
          model={banner}
          collectorId={collectorId}
          configKey={`${status}|${serverConfig ?? ''}|${effectiveConfig}`}
        />
      )}

      <ConnectedPipelines pipelines={pipelines.data?.pipelines ?? []} />

      {serverConfig === undefined && detail.isServerConfigFetching && !effectiveConfig ? (
        <LoadingPlaceholder text="Fetching remote configuration..." />
      ) : hasAnyConfig ? (
        <Card className={styles.card} noMargin>
          <Card.Heading>
            <Stack direction="row" gap={1} alignItems="center">
              <RadioButtonGroup<ConfigView> options={viewModel.options} value={view} onChange={setView} />
              <Tooltip content={description} placement="top">
                <span className={styles.info} aria-label="Configuration view info" tabIndex={0} role="button">
                  <Icon name="info-circle" />
                </span>
              </Tooltip>
            </Stack>
          </Card.Heading>
          <Card.Description className={styles.editorDescription}>
            <div className={styles.editor}>
              <CodeEditor
                key={view}
                value={shownConfig}
                language="hcl"
                readOnly
                showMiniMap={false}
                showLineNumbers
                height="max(50vh, 400px)"
                monacoOptions={{ scrollBeyondLastLine: false, wordWrap: 'on' }}
              />
            </div>
          </Card.Description>
        </Card>
      ) : (
        <div className={styles.muted}>
          Nothing has been sent to this collector so far. Head to the Remote configuration tab and add a pipeline with
          matchers that target it.
        </div>
      )}
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  title: css({ margin: 0 }),
  card: css({ border: `1px solid ${theme.colors.border.weak}` }),
  muted: css({ color: theme.colors.text.secondary }),
  info: css({
    cursor: 'help',
    display: 'inline-flex',
    color: theme.colors.text.secondary,
    padding: theme.spacing(0.5),
    borderRadius: theme.shape.radius.default,
    '&:hover': { background: theme.colors.action.hover, color: theme.colors.text.primary },
  }),
  editorDescription: css({ width: '100%' }),
  editor: css({
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    overflow: 'hidden',
  }),
});
