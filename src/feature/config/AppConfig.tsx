import { css } from '@emotion/css';
import React, { useState } from 'react';
import { lastValueFrom } from 'rxjs';

import { AppPluginMeta, GrafanaTheme2, PluginConfigPageProps, PluginMeta } from '@grafana/data';
import { DataSourcePicker, getBackendSrv } from '@grafana/runtime';
import { Alert, Button, Field, FieldSet, Input, Stack, Switch, Text, TextLink, useStyles2 } from '@grafana/ui';

import { FLEET_INVENTORY_URL } from '../../constants';
import { AppJSONData } from '../common/types';

export interface AppConfigProps extends PluginConfigPageProps<AppPluginMeta<AppJSONData>> {}

const numberOrUndefined = (v: string) => (v.trim() === '' ? undefined : Math.max(0, Number(v)));

const AppConfig = ({ plugin }: AppConfigProps) => {
  const styles = useStyles2(getStyles);
  const { enabled, pinned, jsonData: initial } = plugin.meta;
  const [jsonData, setJsonData] = useState<AppJSONData>(initial ?? {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const set = <K extends keyof AppJSONData>(key: K, value: AppJSONData[K]) =>
    setJsonData((d) => ({ ...d, [key]: value }));
  const text = (key: keyof AppJSONData) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(key, e.currentTarget.value.trim() as never);
  const num = (key: keyof AppJSONData) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(key, numberOrUndefined(e.currentTarget.value) as never);

  const save = async (enable?: boolean) => {
    setSaving(true);
    setError(undefined);
    try {
      await updatePlugin(plugin.meta.id, { enabled: enable ?? enabled, pinned: enable ?? pinned, jsonData });
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the settings');
      setSaving(false);
    }
  };

  return (
    <div className={styles.container}>
      {!enabled && (
        <Alert severity="info" title="Enable CollectorFleetManager">
          <Stack direction="column" alignItems="flex-start">
            <span>
              Once enabled, Fleet Management shows up in the side menu and collectors can begin fetching their
              configuration from this Grafana.
            </span>
            <Button onClick={() => save(true)} disabled={saving}>
              Enable
            </Button>
          </Stack>
        </Alert>
      )}
      {error && <Alert title={error} severity="error" />}

      <FieldSet label="Collector health">
        <Text color="secondary" element="p">
          The health, resource and log views query the telemetry that collectors emit about themselves. Choose where
          that telemetry is stored.
        </Text>
        <Field
          label="Metrics data source"
          description='A Prometheus-compatible source holding series with job="integrations/alloy".'
        >
          <DataSourcePicker
            width={60}
            current={jsonData.metricsDatasourceUid}
            type={['prometheus']}
            noDefault
            onChange={(ds) => set('metricsDatasourceUid', ds.uid)}
            onClear={() => set('metricsDatasourceUid', undefined)}
          />
        </Field>
        <Field label="Logs data source" description="The Loki source that stores the collectors' own logs.">
          <DataSourcePicker
            width={60}
            current={jsonData.logsDatasourceUid}
            type={['loki']}
            noDefault
            onChange={(ds) => set('logsDatasourceUid', ds.uid)}
            onClear={() => set('logsDatasourceUid', undefined)}
          />
        </Field>
      </FieldSet>

      <FieldSet label="Self-monitoring pipelines">
        <Text color="secondary" element="p">
          If the fleet has no self-monitoring pipelines yet, a default set is created automatically, which makes each
          collector ship its own metrics and logs to the URLs below. If you fill in a username, collectors send the
          value of their <code>FLEET_RW_API_KEY</code> environment variable as the password.
        </Text>
        <Field
          label="Metrics remote_write URL"
          description="e.g. http://mimir:9009/api/v1/push, or http://prometheus:9090/api/v1/write for Prometheus"
        >
          <Input
            width={60}
            value={jsonData.metricsWriteUrl ?? ''}
            onChange={text('metricsWriteUrl')}
            placeholder="http://prometheus:9090/api/v1/write"
          />
        </Field>
        <Field label="Metrics username" description="Leave blank when the endpoint needs no basic auth.">
          <Input width={60} value={jsonData.metricsWriteUsername ?? ''} onChange={text('metricsWriteUsername')} />
        </Field>
        <Field label="Logs push URL" description="e.g. http://loki:3100/loki/api/v1/push">
          <Input
            width={60}
            value={jsonData.logsWriteUrl ?? ''}
            onChange={text('logsWriteUrl')}
            placeholder="http://loki:3100/loki/api/v1/push"
          />
        </Field>
        <Field label="Logs username" description="Leave blank when the endpoint needs no basic auth.">
          <Input width={60} value={jsonData.logsWriteUsername ?? ''} onChange={text('logsWriteUsername')} />
        </Field>
      </FieldSet>

      <FieldSet label="Remote configuration endpoint">
        <Field
          label="Public Grafana URL"
          description="Address at which collectors can reach this Grafana; it is inserted into the generated remotecfg snippets. When blank, Grafana's root_url is used."
        >
          <Input
            width={60}
            value={jsonData.publicUrl ?? ''}
            onChange={text('publicUrl')}
            placeholder="https://grafana.example.com"
          />
        </Field>
      </FieldSet>

      <FieldSet label="Limits and housekeeping">
        <Field
          label="Unhealthy after (seconds)"
          description="Silence longer than this flags a collector as unhealthy. Defaults to 300."
        >
          <Input
            width={20}
            type="number"
            value={jsonData.unhealthyAfterSeconds ?? ''}
            onChange={num('unhealthyAfterSeconds')}
            placeholder="300"
          />
        </Field>
        <Field
          label="Inactive after (minutes)"
          description="Silence longer than this moves a collector to inactive. Defaults to 180."
        >
          <Input
            width={20}
            type="number"
            value={jsonData.inactiveAfterMinutes ?? ''}
            onChange={num('inactiveAfterMinutes')}
            placeholder="180"
          />
        </Field>
        <Field label="Remove inactive collectors after (days)" description="Defaults to 30.">
          <Input
            width={20}
            type="number"
            value={jsonData.deleteInactiveAfterDays ?? ''}
            onChange={num('deleteInactiveAfterDays')}
            placeholder="30"
          />
        </Field>
        <Field label="Never remove inactive collectors">
          <Switch
            value={!!jsonData.disableInactiveCollectorGc}
            onChange={(e) => set('disableInactiveCollectorGc', e.currentTarget.checked)}
          />
        </Field>
        <Field label="Maximum pipelines" description="Defaults to 200.">
          <Input
            width={20}
            type="number"
            value={jsonData.maxPipelines ?? ''}
            onChange={num('maxPipelines')}
            placeholder="200"
          />
        </Field>
        <Field label="Maximum collectors" description="Defaults to 5000.">
          <Input
            width={20}
            type="number"
            value={jsonData.maxCollectors ?? ''}
            onChange={num('maxCollectors')}
            placeholder="5000"
          />
        </Field>
        <Field
          label="Data path"
          description="Folder that holds the SQLite file. When blank, <grafana data>/collectorfleetmanager is used."
        >
          <Input
            width={60}
            value={jsonData.dataPath ?? ''}
            onChange={text('dataPath')}
            placeholder="/var/lib/grafana/collectorfleetmanager"
          />
        </Field>
      </FieldSet>

      <Stack gap={2} alignItems="center">
        <Button onClick={() => save()} disabled={saving} data-testid="cfm-config-save">
          Save settings
        </Button>
        {enabled && <TextLink href={FLEET_INVENTORY_URL}>Open Fleet Management</TextLink>}
      </Stack>
    </div>
  );
};

export default AppConfig;

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    maxWidth: 900,
    'fieldset + fieldset': { marginTop: theme.spacing(3) },
  }),
});

const updatePlugin = async (pluginId: string, data: Partial<PluginMeta<AppJSONData>>) => {
  const response = getBackendSrv().fetch({ url: `/api/plugins/${pluginId}/settings`, method: 'POST', data });
  return lastValueFrom(response);
};
