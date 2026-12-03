import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Collapse, Icon, LinkButton, Tooltip, useStyles2 } from '@grafana/ui';

import { REMOTE_CONFIGURATION_URL, UPDATE_CONFIGURATION_URL } from '../../../constants';
import { Pipeline, PipelineSource_SourceType } from '../../../gen/pipeline/v2/pipeline_pb';
import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../common/utils/permissions';

function isManagedExternally(pipeline: Pipeline): boolean {
  const type = pipeline.source?.type;
  return type === PipelineSource_SourceType.GIT || type === PipelineSource_SourceType.TERRAFORM;
}

/** "Connected pipelines": the pipelines whose matchers select this collector. */
export function ConnectedPipelines({ pipelines }: { pipelines: Pipeline[] }) {
  const styles = useStyles2(getStyles);
  const [isOpen, setIsOpen] = useState(false);
  const canEdit = canWritePipelines();

  if (pipelines.length === 0) {
    return null;
  }

  return (
    <Collapse
      label={
        <>
          <Icon name="cube" className={styles.icon} aria-hidden />
          Connected pipelines
          <Badge text={String(pipelines.length)} color="blue" className={styles.badge} />
        </>
      }
      isOpen={isOpen}
      onToggle={() => setIsOpen(!isOpen)}
      className={styles.collapse}
    >
      <div className={styles.content}>
        {pipelines.map((pipeline) => {
          const managed = isManagedExternally(pipeline);
          const editHref = pipeline.id ? `${UPDATE_CONFIGURATION_URL}/${pipeline.id}` : undefined;
          const disabled = managed || !canEdit || !editHref;
          const tooltip = managed
            ? 'Read-only: this pipeline is owned by an external tool'
            : !canEdit
              ? PIPELINE_WRITE_DENIED_TEXT
              : !editHref
                ? 'Read-only: the pipeline has no ID'
                : 'Edit';
          const viewHref = `${REMOTE_CONFIGURATION_URL}?${new URLSearchParams({ pipeline_name: pipeline.name })}`;
          return (
            <div key={pipeline.id ?? pipeline.name} className={styles.item}>
              <a href={viewHref} className={styles.link}>
                <Icon name="cube" aria-hidden />
                <span className={styles.name}>{pipeline.name}</span>
                {pipeline.enabled === false && <Badge text="Disabled" color="darkgrey" />}
              </a>
              <Tooltip content={tooltip}>
                <span className={styles.inline}>
                  <LinkButton
                    icon="edit"
                    variant="secondary"
                    fill="text"
                    size="sm"
                    href={disabled ? undefined : editHref}
                    disabled={disabled}
                    aria-label={`Edit pipeline ${pipeline.name}`}
                  />
                </span>
              </Tooltip>
            </div>
          );
        })}
      </div>
    </Collapse>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  collapse: css({ marginBottom: theme.spacing(0.5) }),
  icon: css({ marginRight: 5 }),
  badge: css({ marginLeft: theme.spacing(1) }),
  content: css({ marginLeft: 19, display: 'flex', flexDirection: 'column', maxHeight: 250, overflowY: 'auto' }),
  item: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(1),
    padding: theme.spacing(0.5),
  }),
  link: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    flex: 1,
    minWidth: 0,
    color: theme.colors.text.link,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  name: css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
  inline: css({ display: 'inline-flex' }),
});
