import { css } from '@emotion/css';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Alert,
  Button,
  Collapse,
  Combobox,
  Drawer,
  Field,
  Input,
  RadioButtonGroup,
  Stack,
  Switch,
  TextArea,
  useStyles2,
} from '@grafana/ui';

import { listAllCollectors } from '../../discovered-hosts/hooks/useDiscoveredHosts';
import { errorMessage, networkApi, networkKeys, Preview, Scan, ScanConfig, SecurityLevel } from '../api';
import { DEFAULT_SCAN, requiredEnv, SCAN_NAME_PATTERN, splitLines, splitList, toScanName } from '../utils/devices';

interface Props {
  scan?: Scan;
  onClose: () => void;
}

const AUTH_PROTOCOLS = ['MD5', 'SHA', 'SHA224', 'SHA256', 'SHA384', 'SHA512'];
const PRIV_PROTOCOLS = ['DES', 'AES', 'AES192', 'AES256', 'AES192C', 'AES256C'];
const INTERVALS = ['5m', '15m', '30m', '1h', '6h', '24h'];

/** Text-area state for the list fields, so typing a separator is not swallowed. */
interface ListText {
  ranges: string;
  exclude: string;
  matchers: string;
  followRanges: string;
}

const collectorMatcher = (id: string) => `collector.ID="${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function DiscoveryForm({ scan, onClose }: Props) {
  const styles = useStyles2(getStyles);
  const queryClient = useQueryClient();
  const [cfg, setCfg] = useState<ScanConfig>(() => ({ ...DEFAULT_SCAN, ...(scan?.config ?? {}) }));
  const [lists, setLists] = useState<ListText>(() => ({
    ranges: (scan?.config.ranges ?? []).join('\n'),
    exclude: (scan?.config.exclude ?? []).join('\n'),
    matchers: (scan?.config.matchers ?? []).join('\n'),
    followRanges: (scan?.config.followRanges ?? []).join('\n'),
  }));
  const [preview, setPreview] = useState<Preview | undefined>();
  const [showPreview, setShowPreview] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  const collectors = useQuery({
    queryKey: ['network', 'collectors'],
    queryFn: ({ signal }) => listAllCollectors(signal),
    staleTime: 60_000,
  });
  const collectorOptions = useMemo(
    () =>
      (collectors.data ?? []).map((c) => ({
        label: c.name && c.name !== c.id ? `${c.id} (${c.name})` : c.id,
        value: c.id,
      })),
    [collectors.data]
  );

  const set = <K extends keyof ScanConfig>(key: K, value: ScanConfig[K]) => {
    setCfg((c) => ({ ...c, [key]: value }));
    setPreview(undefined);
  };
  const setList = (key: keyof ListText, value: string) => {
    setLists((l) => ({ ...l, [key]: value }));
    setPreview(undefined);
  };

  const full: ScanConfig = {
    ...cfg,
    ranges: splitList(lists.ranges),
    exclude: splitList(lists.exclude),
    matchers: splitLines(lists.matchers),
    followRanges: splitList(lists.followRanges),
  };
  const nameValid = SCAN_NAME_PATTERN.test(cfg.name);
  const selectedCollector = (() => {
    const m = full.matchers.length === 1 ? /^collector\.ID="(.*)"$/.exec(full.matchers[0]) : null;
    return m ? m[1] : null;
  })();

  const save = useMutation({
    mutationFn: () => (scan ? networkApi.updateScan(scan.id, full) : networkApi.createScan(full)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: networkKeys.all });
      onClose();
    },
  });
  const previewMutation = useMutation({
    mutationFn: () => networkApi.preview(full, scan?.id),
    onSuccess: (p) => {
      setPreview(p);
      setShowPreview(true);
    },
  });

  const error = save.error || previewMutation.error;
  const canSubmit = nameValid && full.ranges.length > 0 && full.matchers.length > 0;

  return (
    <Drawer
      title={scan ? `Edit discovery ${scan.config.name}` : 'New network discovery'}
      subtitle="Collectors poll these addresses over SNMP and report what answers"
      onClose={onClose}
      size="lg"
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h4>What to scan</h4>
        <Field
          label="Name"
          description="Letters, digits and underscores. The generated pipeline is called network_discovery_<name>."
          invalid={cfg.name !== '' && !nameValid}
          error="Start with a letter or underscore; use only letters, digits and underscores (at most 40)"
          required
        >
          <Input
            value={cfg.name}
            placeholder="head_office"
            onChange={(e) => set('name', e.currentTarget.value)}
            onBlur={(e) =>
              !SCAN_NAME_PATTERN.test(e.currentTarget.value) && set('name', toScanName(e.currentTarget.value))
            }
          />
        </Field>
        <Field label="Description">
          <Input value={cfg.description ?? ''} onChange={(e) => set('description', e.currentTarget.value)} />
        </Field>
        <Field
          label="Address ranges"
          description="One per line: a CIDR (10.0.0.0/24), a range (10.0.0.10-10.0.0.50 or 10.0.0.10-50) or a single address. At most 1024 addresses."
          required
        >
          <TextArea
            rows={4}
            value={lists.ranges}
            placeholder={'10.0.0.0/24\n10.0.1.1-10.0.1.20'}
            onChange={(e) => setList('ranges', e.currentTarget.value)}
          />
        </Field>
        <Field label="Exclude" description="Addresses or ranges never to poll, also when found as a neighbor.">
          <TextArea rows={2} value={lists.exclude} onChange={(e) => setList('exclude', e.currentTarget.value)} />
        </Field>

        <h4>Which collector scans</h4>
        <Field
          label="Collector"
          description="Pick the collector that can reach these devices. Every collector that matches polls all addresses, so usually choose exactly one."
        >
          <Combobox
            options={collectorOptions}
            value={selectedCollector}
            loading={collectors.isLoading}
            placeholder="Choose a collector"
            onChange={(o) => o && setList('matchers', collectorMatcher(o.value))}
          />
        </Field>
        <Field
          label="Matchers"
          description='One per line, combined with AND, for example collector.ID="edge-1" or site="amsterdam".'
          required
        >
          <TextArea rows={2} value={lists.matchers} onChange={(e) => setList('matchers', e.currentTarget.value)} />
        </Field>

        <h4>SNMP credentials</h4>
        <p className={styles.hint}>
          Credentials are not stored in Grafana. The collector reads them from the environment variables named here.
        </p>
        <Field label="SNMP version">
          <RadioButtonGroup
            options={[
              { label: 'v2c', value: '2c' as const },
              { label: 'v3', value: '3' as const },
            ]}
            value={cfg.version}
            onChange={(v) => set('version', v)}
          />
        </Field>
        {cfg.version === '2c' ? (
          <Field label="Community variable">
            <Input value={cfg.communityEnv ?? ''} onChange={(e) => set('communityEnv', e.currentTarget.value)} />
          </Field>
        ) : (
          <>
            <Field label="Username variable">
              <Input value={cfg.usernameEnv ?? ''} onChange={(e) => set('usernameEnv', e.currentTarget.value)} />
            </Field>
            <Field label="Security level">
              <RadioButtonGroup
                options={[
                  { label: 'noAuthNoPriv', value: 'noAuthNoPriv' as SecurityLevel },
                  { label: 'authNoPriv', value: 'authNoPriv' as SecurityLevel },
                  { label: 'authPriv', value: 'authPriv' as SecurityLevel },
                ]}
                value={cfg.securityLevel}
                onChange={(v) => set('securityLevel', v)}
              />
            </Field>
            {cfg.securityLevel !== 'noAuthNoPriv' && (
              <Stack direction="row" gap={2}>
                <Field label="Auth protocol">
                  <Combobox
                    width={16}
                    options={AUTH_PROTOCOLS.map((p) => ({ label: p, value: p }))}
                    value={cfg.authProtocol}
                    onChange={(o) => o && set('authProtocol', o.value)}
                  />
                </Field>
                <Field label="Auth password variable" className={styles.grow}>
                  <Input
                    value={cfg.authPasswordEnv ?? ''}
                    onChange={(e) => set('authPasswordEnv', e.currentTarget.value)}
                  />
                </Field>
              </Stack>
            )}
            {cfg.securityLevel === 'authPriv' && (
              <Stack direction="row" gap={2}>
                <Field label="Privacy protocol">
                  <Combobox
                    width={16}
                    options={PRIV_PROTOCOLS.map((p) => ({ label: p, value: p }))}
                    value={cfg.privProtocol}
                    onChange={(o) => o && set('privProtocol', o.value)}
                  />
                </Field>
                <Field label="Privacy password variable" className={styles.grow}>
                  <Input
                    value={cfg.privPasswordEnv ?? ''}
                    onChange={(e) => set('privPasswordEnv', e.currentTarget.value)}
                  />
                </Field>
              </Stack>
            )}
          </>
        )}

        <h4>Neighbors</h4>
        <Field
          label="Read LLDP/CDP neighbors"
          description="Walks the neighbor tables of every device, to show how devices are connected."
        >
          <Switch value={cfg.neighbors} onChange={(e) => set('neighbors', e.currentTarget.checked)} />
        </Field>
        <Field
          label="Follow neighbors"
          description="Adds the management addresses that neighbors report as new targets, so the discovery spreads through the network by itself."
        >
          <Switch
            value={cfg.followNeighbors}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setCfg((c) => ({ ...c, followNeighbors: on, neighbors: on ? true : c.neighbors }));
              setPreview(undefined);
            }}
          />
        </Field>
        {cfg.followNeighbors && (
          <>
            <Field
              label="Follow only within"
              description="Ranges neighbors may be followed into. Empty means private addresses only (10/8, 172.16/12, 192.168/16)."
            >
              <TextArea
                rows={2}
                value={lists.followRanges}
                onChange={(e) => setList('followRanges', e.currentTarget.value)}
              />
            </Field>
            <Field
              label="Most addresses to learn"
              description="A safety cap on targets added from neighbors (at most 1024)."
            >
              <Input
                type="number"
                width={16}
                min={1}
                max={1024}
                value={cfg.maxLearned ?? 256}
                onChange={(e) => set('maxLearned', Number(e.currentTarget.value) || 0)}
              />
            </Field>
            {scan && scan.learned.length > 0 && (
              <p className={styles.hint}>
                {scan.learned.length} address(es) learned so far: {scan.learned.slice(0, 12).join(', ')}
                {scan.learned.length > 12 ? ', ...' : ''}
              </p>
            )}
          </>
        )}

        <Collapse label="Polling and reporting" isOpen={advanced} onToggle={() => setAdvanced(!advanced)}>
          <Stack direction="row" gap={2} wrap="wrap">
            <Field label="Poll every" description="At least 1m.">
              <Combobox
                width={16}
                createCustomValue
                options={INTERVALS.map((i) => ({ label: i, value: i }))}
                value={cfg.interval}
                onChange={(o) => o && set('interval', o.value)}
              />
            </Field>
            <Field label="Timeout per request">
              <Input width={12} value={cfg.timeout ?? ''} onChange={(e) => set('timeout', e.currentTarget.value)} />
            </Field>
            <Field label="UDP port">
              <Input
                type="number"
                width={12}
                value={cfg.port ?? 161}
                onChange={(e) => set('port', Number(e.currentTarget.value) || 0)}
              />
            </Field>
          </Stack>
          <Field
            label="Report token variable"
            description="Holds the Grafana service account token the collector reports results with. The install instructions already set FLEET_API_TOKEN."
          >
            <Input value={cfg.tokenEnv} onChange={(e) => set('tokenEnv', e.currentTarget.value)} />
          </Field>
          <Field
            label="Also send device metrics"
            description="Writes the polled values (uptime and the facts as labels) to the metrics endpoint from the plugin configuration, for dashboards."
          >
            <Switch value={cfg.sendMetrics} onChange={(e) => set('sendMetrics', e.currentTarget.checked)} />
          </Field>
        </Collapse>

        <Field label="Enabled" description="A disabled discovery keeps its devices but its collectors stop polling.">
          <Switch value={cfg.enabled} onChange={(e) => set('enabled', e.currentTarget.checked)} />
        </Field>

        <Alert severity="info" title="Set these environment variables on the collector">
          <code>{requiredEnv(full).join(', ')}</code>
        </Alert>

        {error && (
          <Alert severity="error" title={save.error ? 'Could not save the discovery' : 'Could not build the preview'}>
            {errorMessage(error)}
          </Alert>
        )}

        {preview && showPreview && (
          <div className={styles.preview}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <strong>
                Generated pipeline: {preview.targetCount} target{preview.targetCount === 1 ? '' : 's'}
              </strong>
              <Button size="sm" variant="secondary" fill="text" icon="times" onClick={() => setShowPreview(false)}>
                Hide
              </Button>
            </Stack>
            <pre className={styles.code}>{preview.contents}</pre>
          </div>
        )}

        <Stack direction="row" gap={1}>
          <Button type="submit" disabled={!canSubmit || save.isPending} icon={save.isPending ? 'spinner' : undefined}>
            {scan ? 'Save' : 'Create discovery'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!canSubmit || previewMutation.isPending}
            onClick={() => previewMutation.mutate()}
          >
            Preview pipeline
          </Button>
          <Button type="button" variant="secondary" fill="text" onClick={onClose}>
            Cancel
          </Button>
        </Stack>
      </form>
    </Drawer>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  form: css({
    maxWidth: 760,
    h4: { marginTop: theme.spacing(3) },
  }),
  hint: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  grow: css({ flexGrow: 1 }),
  preview: css({ margin: theme.spacing(2, 0) }),
  code: css({
    maxHeight: 420,
    overflow: 'auto',
    fontSize: theme.typography.bodySmall.fontSize,
    marginTop: theme.spacing(1),
  }),
});
