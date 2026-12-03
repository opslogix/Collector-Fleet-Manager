import { css } from '@emotion/css';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { config } from '@grafana/runtime';
import { ClipboardButton, Field, Input, Modal, TextLink, useStyles2 } from '@grafana/ui';

import { ALLOY_REMOTECFG_DOCS_URL } from '../../../../constants';
import { useFleetApiUrl } from '../../../common/hooks/usePublicUrl';
import { remotecfgSnippet } from '../../../common/utils/remotecfgSnippet';

const ALLOY_INSTALL_DOCS_URL = 'https://grafana.com/docs/alloy/latest/set-up/install/';

/**
 * The cloud's "Install Alloy" flow, adapted to OSS: a remotecfg block pointing at this plugin's
 * Fleet Management API plus the steps to authenticate the collector.
 */
export function InstallAlloyModal({ onClose }: { onClose: () => void }) {
  const styles = useStyles2(getStyles);
  const url = useFleetApiUrl();
  const [collectorId, setCollectorId] = useState('');

  const snippet = useMemo(() => {
    const id = collectorId.trim();
    const block = remotecfgSnippet({ url, collectorId: id || undefined });
    // Without an explicit id, let FLEET_COLLECTOR_ID override the hostname default.
    return id
      ? block
      : block.replace('= constants.hostname', '= coalesce(sys.env("FLEET_COLLECTOR_ID"), constants.hostname)');
  }, [url, collectorId]);

  const serviceAccountsUrl = `${config.appSubUrl ?? ''}/org/serviceaccounts`;

  return (
    <Modal title="Install Alloy" isOpen onDismiss={onClose} className={styles.modal}>
      <ol className={styles.steps}>
        <li>
          <strong>Get Grafana Alloy running</strong> on each machine that should join the fleet (instructions are in the{' '}
          <TextLink href={ALLOY_INSTALL_DOCS_URL} external>
            Alloy setup docs
          </TextLink>
          ).
        </li>
        <li>
          <strong>Issue a token for Alloy.</strong> Under{' '}
          <TextLink href={serviceAccountsUrl}>Administration › Service accounts</TextLink>, add a service account that
          has the <em>Viewer</em> role, then generate a token on it.
        </li>
        <li>
          <strong>Give the Alloy service these environment variables</strong>:
          <ul>
            <li>
              <code>FLEET_API_TOKEN</code>: the token from the previous step.
            </li>
            <li>
              <code>FLEET_COLLECTOR_ID</code> (optional): an ID that is unique in the fleet. When unset, the host name
              is used.
            </li>
          </ul>
        </li>
        <li>
          <strong>Paste the block below</strong> into the Alloy configuration file and restart the service. As soon as
          it polls for the first time, the collector is listed in the inventory.
        </li>
      </ol>

      <Field
        label="Collector ID"
        description="Leave empty to fall back to FLEET_COLLECTOR_ID, then the host name. Fill in to pin a fixed ID."
      >
        <Input
          value={collectorId}
          placeholder="constants.hostname"
          onChange={(e) => setCollectorId(e.currentTarget.value)}
          width={40}
        />
      </Field>

      <div className={styles.snippetHeader}>
        <span>Remote configuration block</span>
        <ClipboardButton icon="copy" variant="secondary" size="sm" getText={() => snippet}>
          Copy
        </ClipboardButton>
      </div>
      <pre className={styles.snippet} data-testid="install-alloy-snippet">
        {snippet}
      </pre>
      <p className={styles.muted}>
        More settings, including static <code>attributes</code> that pipelines can match on, are described in the{' '}
        <TextLink href={ALLOY_REMOTECFG_DOCS_URL} external>
          remotecfg reference
        </TextLink>
        .
      </p>

      <Modal.ButtonRow>
        <ClipboardButton icon="copy" variant="primary" getText={() => snippet}>
          Copy to clipboard
        </ClipboardButton>
      </Modal.ButtonRow>
    </Modal>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  modal: css({ width: 800, maxWidth: '95vw' }),
  steps: css({
    paddingLeft: theme.spacing(2.5),
    marginBottom: theme.spacing(2),
    li: { marginBottom: theme.spacing(1) },
    ul: { paddingLeft: theme.spacing(2.5), marginTop: theme.spacing(0.5) },
  }),
  snippetHeader: css({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing(1),
    fontWeight: theme.typography.fontWeightMedium,
  }),
  snippet: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: theme.typography.bodySmall.fontSize,
    tabSize: 4,
    whiteSpace: 'pre',
    overflowX: 'auto',
  }),
  muted: css({ color: theme.colors.text.secondary }),
});
