import { css, cx } from '@emotion/css';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import {
  Badge,
  Card,
  Combobox,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  RadioButtonGroup,
  Stack,
  TextLink,
  useStyles2,
} from '@grafana/ui';

import { ALLOY_REMOTECFG_DOCS_URL } from '../../../../constants';
import { ConfigType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { CONFIGURATION_TEMPLATES, filterTemplates, Platform, PLATFORM_OPTIONS } from '../../templates/catalog';
import { alloyIconSrc, otelIconSrc } from '../shared/icons';
import { TemplateType, useWizard } from './wizardState';

const TEMPLATE_TYPE_OPTIONS = [
  { label: 'Configuration template', value: TemplateType.Integration },
  { label: 'Custom configuration', value: TemplateType.Custom },
];

const ALLOY_DOCS_URL = 'https://grafana.com/docs/alloy/latest/';

export function SelectConfiguration() {
  const styles = useStyles2(getStyles);
  const { state, dispatch } = useWizard();
  const { configType, templateType, platform, templateId } = state.data;
  const [search, setSearch] = useState('');

  const templates = useMemo(
    () => filterTemplates(CONFIGURATION_TEMPLATES, { configType, platform, search }),
    [configType, platform, search]
  );

  return (
    <div className={styles.container}>
      <h3>Which collector will run this pipeline?</h3>
      <Stack direction="row" gap={2}>
        <Card
          isSelected={configType === ConfigType.ALLOY}
          onClick={() => dispatch({ type: 'setConfigType', configType: ConfigType.ALLOY })}
          className={styles.typeCard}
        >
          <Card.Heading>Alloy</Card.Heading>
          <Card.Description>
            Grafana&apos;s open source telemetry agent, built on OpenTelemetry Collector components. Pipelines are
            written in the Alloy configuration language and can mix OpenTelemetry and Prometheus pipelines freely.
          </Card.Description>
          <Card.Figure>
            <img src={alloyIconSrc} alt="" width={40} height={40} />
          </Card.Figure>
        </Card>
        <Card
          isSelected={configType === ConfigType.OTEL}
          onClick={() => dispatch({ type: 'setConfigType', configType: ConfigType.OTEL })}
          className={styles.typeCard}
        >
          <Card.Heading>OpenTelemetry</Card.Heading>
          <Card.Description>
            The CNCF reference collector. A single process ingests, transforms and forwards traces, metrics and logs,
            configured in YAML, so one agent can stand in for several.
          </Card.Description>
          <Card.Figure>
            <img src={otelIconSrc} alt="" width={40} height={40} />
          </Card.Figure>
        </Card>
      </Stack>

      <h3 className={styles.section}>Starting point</h3>
      <RadioButtonGroup
        options={TEMPLATE_TYPE_OPTIONS}
        value={templateType}
        onChange={(value) => dispatch({ type: 'setTemplateType', templateType: value })}
      />

      {templateType === TemplateType.Integration && (
        <>
          <p className={styles.section}>
            Pick the platform you run on, then an integration. We fill the editor with a ready-made pipeline that you
            are free to change afterwards.
          </p>
          <Field label="Platform" htmlFor="new-pipeline-platform-select">
            <div className={styles.platform}>
              <Combobox
                id="new-pipeline-platform-select"
                options={PLATFORM_OPTIONS}
                value={platform}
                onChange={(option) => option && dispatch({ type: 'setPlatform', platform: option.value as Platform })}
              />
            </div>
          </Field>
          <div className={styles.search}>
            <Input
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              prefix={<Icon name="search" />}
              suffix={
                search ? (
                  <IconButton name="times" size="sm" aria-label="Clear search" onClick={() => setSearch('')} />
                ) : undefined
              }
              placeholder="Search integrations"
              aria-label="Search integrations"
            />
          </div>
          {templates.length === 0 ? (
            <EmptyState variant="not-found" message="No integrations found" hideImage>
              Try a different platform or search term.
            </EmptyState>
          ) : (
            <div className={styles.list} role="radiogroup" aria-label="Integrations">
              {templates.map((t) => {
                const selected = t.id === templateId;
                return (
                  <label key={t.id} className={cx(styles.row, selected && styles.rowSelected)}>
                    <input
                      type="radio"
                      name="configuration-template"
                      value={t.id}
                      checked={selected}
                      onChange={() => dispatch({ type: 'setTemplate', templateId: t.id })}
                      className={styles.radio}
                    />
                    <img
                      src={t.configType === ConfigType.OTEL ? otelIconSrc : alloyIconSrc}
                      alt=""
                      width={24}
                      height={24}
                    />
                    <div className={styles.rowText}>
                      <div className={styles.rowTitle}>
                        {t.name}
                        <Badge text={t.category} color="darkgrey" className={styles.category} />
                      </div>
                      <div className={styles.rowDescription}>{t.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
          <p className={styles.note}>
            The endpoints in each template, for example <code>http://prometheus:9090/api/v1/write</code> and{' '}
            <code>http://loki:3100/loki/api/v1/push</code>, are stand-ins. Point them at your real backends before
            activating the pipeline.
          </p>
        </>
      )}

      {templateType === TemplateType.Custom && (
        <p className={styles.section}>
          Start from an empty editor and write the pipeline yourself. If you need a reference, see the{' '}
          <TextLink
            href={
              configType === ConfigType.OTEL ? 'https://opentelemetry.io/docs/collector/configuration/' : ALLOY_DOCS_URL
            }
            external
          >
            documentation
          </TextLink>
          . Collectors fetch pipelines using the{' '}
          <TextLink href={ALLOY_REMOTECFG_DOCS_URL} external>
            remotecfg
          </TextLink>{' '}
          block.
          <br />
          Press &ldquo;Next&rdquo; when you are ready to open the editor.
        </p>
      )}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    paddingBottom: theme.spacing(2),
  }),
  section: css({
    marginTop: theme.spacing(4),
  }),
  typeCard: css({
    flex: 1,
    maxWidth: 560,
  }),
  platform: css({
    maxWidth: 200,
  }),
  search: css({
    maxWidth: 600,
    marginBottom: theme.spacing(2),
  }),
  list: css({
    display: 'flex',
    flexDirection: 'column',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    maxHeight: 480,
    overflowY: 'auto',
  }),
  row: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.5, 2),
    borderBottom: `1px solid ${theme.colors.border.weak}`,
    cursor: 'pointer',
    margin: 0,
    '&:last-child': {
      borderBottom: 'none',
    },
    '&:hover': {
      background: theme.colors.action.hover,
    },
  }),
  rowSelected: css({
    background: theme.colors.action.selected,
  }),
  radio: css({
    accentColor: theme.colors.primary.main,
    width: 16,
    height: 16,
    flexShrink: 0,
  }),
  rowText: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.25),
    minWidth: 0,
  }),
  rowTitle: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    fontWeight: theme.typography.fontWeightMedium,
  }),
  category: css({
    fontWeight: theme.typography.fontWeightRegular,
  }),
  rowDescription: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  note: css({
    marginTop: theme.spacing(1),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
