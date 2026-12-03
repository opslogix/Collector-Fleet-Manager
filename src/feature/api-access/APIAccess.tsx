import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2, usePluginContext } from '@grafana/data';
import { config } from '@grafana/runtime';
import { ClipboardButton, CodeEditor, Stack, Text, TextLink, useStyles2 } from '@grafana/ui';

import { ALLOY_REMOTECFG_DOCS_URL, FLEET_MANAGEMENT_API_DOCS_URL } from '../../constants';
import { useFleetApiUrl } from '../common/hooks/usePublicUrl';
import { remotecfgSnippet } from '../common/utils/remotecfgSnippet';

const CopyableUrl = ({ value }: { value: string }) => {
  const styles = useStyles2(getStyles);
  return (
    <div className={styles.url}>
      <code>{value}</code>
      <ClipboardButton icon="copy" variant="secondary" fill="text" size="sm" getText={() => value} aria-label="Copy" />
    </div>
  );
};

const APIAccess = () => {
  const styles = useStyles2(getStyles);
  const baseUrl = useFleetApiUrl();
  const snippet = remotecfgSnippet({ url: baseUrl, attributes: { env: 'production' } });
  const appSubUrl = config.appSubUrl ?? '';
  const version = usePluginContext()?.meta.info.version;

  return (
    <div className={styles.container}>
      <Text element="p">
        Collectors and configuration pipelines can be created, read, updated and deleted programmatically through the
        Fleet Management API.
      </Text>
      <Text element="p">
        Requests and responses follow the same wire format as Grafana&apos;s Fleet Management API, so the upstream{' '}
        <TextLink href={FLEET_MANAGEMENT_API_DOCS_URL} external>
          API reference
        </TextLink>{' '}
        applies here too.
      </Text>

      <section className={styles.section}>
        <Text element="h3">Endpoints</Text>
        <Text element="p">
          Point the <code>url</code> attribute of a <code>remotecfg</code> block at this address.
        </Text>
        <CopyableUrl value={baseUrl} />
        <Text element="p">Collector service endpoint:</Text>
        <CopyableUrl value={`${baseUrl}/collector.v1.CollectorService/`} />
        <Text element="p">Pipeline service endpoint:</Text>
        <CopyableUrl value={`${baseUrl}/pipeline.v1.PipelineService/`} />
      </section>

      <section className={styles.section}>
        <Text element="h3">Authentication</Text>
        <Text element="p">
          Requests are authenticated by Grafana itself using a service account token. Send it either as a Bearer token,
          or as Basic Auth with <code>api_key</code> for the user name and the token in the password field.
        </Text>
        <Stack direction="column" gap={1}>
          <Text color="secondary">
            A token with the <strong>Viewer</strong> role is enough for a collector to fetch its configuration. Scripts
            that modify pipelines or collectors require the <strong>Editor</strong> role.
          </Text>
          <div>
            <TextLink href={`${appSubUrl}/org/serviceaccounts/create`}>New service account</TextLink>
          </div>
        </Stack>
      </section>

      <section className={styles.section}>
        <Text element="h3">Hooking up Alloy</Text>
        <Text element="p">
          Paste the snippet below into the collector&apos;s Alloy configuration, then export the service account token
          as <code>FLEET_API_TOKEN</code>. All options are described in the{' '}
          <TextLink href={ALLOY_REMOTECFG_DOCS_URL} external>
            remotecfg reference
          </TextLink>
          .
        </Text>
        <div className={styles.snippet}>
          <CodeEditor value={snippet} language="hcl" readOnly height={260} showLineNumbers={false} />
          <ClipboardButton icon="copy" variant="secondary" getText={() => snippet}>
            Copy
          </ClipboardButton>
        </div>
      </section>

      <Text color="secondary" variant="bodySmall">
        CollectorFleetManager {version}
      </Text>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({ maxWidth: 1000 }),
  section: css({ marginTop: theme.spacing(4), marginBottom: theme.spacing(2) }),
  url: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1, 1, 1.5),
    marginBottom: theme.spacing(2),
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    code: { background: 'none', border: 'none', padding: 0 },
  }),
  snippet: css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    '& > div:first-child': { width: '100%' },
  }),
});

export default APIAccess;
