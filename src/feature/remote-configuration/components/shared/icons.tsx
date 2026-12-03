import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Icon, Tooltip, useStyles2 } from '@grafana/ui';

import { ConfigType, Pipeline, PipelineSource_SourceType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { getSourceLabel } from '../../utils/pipelines';

import { alloyMarkDataUrl, otelMarkDataUrl } from '../../../common/brand';

export const alloyIconSrc = alloyMarkDataUrl;
export const otelIconSrc = otelMarkDataUrl;

export function configTypeLabel(configType: ConfigType | undefined): string {
  return configType === ConfigType.OTEL ? 'OpenTelemetry' : 'Alloy';
}

export function ConfigTypeIcon({ configType, size = 16 }: { configType?: ConfigType; size?: number }) {
  const label = `${configTypeLabel(configType)} configuration pipeline`;
  return (
    <Tooltip content={label}>
      <img src={configType === ConfigType.OTEL ? otelIconSrc : alloyIconSrc} width={size} height={size} alt={label} />
    </Tooltip>
  );
}

/** Icon of the system that created the pipeline (Grafana, Git, Terraform); nothing for user pipelines. */
export function SourceIcon({ pipeline }: { pipeline: Pick<Pipeline, 'source'> }) {
  const styles = useStyles2(getStyles);
  const label = getSourceLabel(pipeline);
  if (!label) {
    return null;
  }
  const type = pipeline.source?.type;
  return (
    <Tooltip content={`This configuration was created in ${label}`}>
      <span className={styles.source} aria-label={label}>
        {type === PipelineSource_SourceType.GIT ? (
          <Icon name="github" />
        ) : type === PipelineSource_SourceType.TERRAFORM ? (
          <Icon name="cube" />
        ) : (
          <Icon name="grafana" />
        )}
      </span>
    </Tooltip>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  source: css({
    display: 'inline-flex',
    marginLeft: theme.spacing(2),
    color: theme.colors.text.secondary,
  }),
});
