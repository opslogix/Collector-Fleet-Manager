import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2, IconName } from '@grafana/data';
import { Badge, BadgeColor, useStyles2 } from '@grafana/ui';

import { HistoryEntry } from '../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { PipelineRevision_Operation } from '../../../../gen/pipeline/v2/pipeline_pb';
import { formatDateTime, getOperationText, toDate } from '../../utils/pipelines';
import { MatcherBadges } from '../shared/MatcherBadges';
import { AuthorCell } from './AuthorCell';

export function getEventBadge(operation: PipelineRevision_Operation): { color: BadgeColor; icon: IconName } {
  switch (operation) {
    case PipelineRevision_Operation.INSERT:
      return { color: 'green', icon: 'plus-circle' };
    case PipelineRevision_Operation.UPDATE:
      return { color: 'blue', icon: 'pen' };
    case PipelineRevision_Operation.DELETE:
      return { color: 'red', icon: 'trash-alt' };
    default:
      return { color: 'darkgrey', icon: 'question-circle' };
  }
}

/** Header card describing one revision: event, when, who, revision id and matching attributes. */
export function StatsDisplay({ revision }: { revision: HistoryEntry }) {
  const styles = useStyles2(getStyles);
  const { color, icon } = getEventBadge(revision.operation);
  const matchers = revision.operation !== PipelineRevision_Operation.DELETE ? (revision.snapshot?.matchers ?? []) : [];
  const items: Array<{ label: string; content: React.ReactNode; wide?: boolean }> = [
    { label: 'When', content: <span>{formatDateTime(toDate(revision.createdAt))}</span> },
    { label: 'Changed by', content: <AuthorCell author={revision.author} /> },
    { label: 'Revision ID', content: <span>{revision.revisionId}</span> },
    { label: 'Name', content: <span>{revision.snapshot?.name}</span> },
    {
      label: 'Matching attributes',
      wide: true,
      content: <MatcherBadges matchers={matchers} max={6} emptyText={<span className={styles.muted}>—</span>} />,
    },
  ];
  return (
    <div className={styles.header}>
      <Badge text={getOperationText(revision.operation)} color={color} icon={icon} />
      {items.map(({ label, content, wide }) => (
        <React.Fragment key={label}>
          {!wide && <div className={styles.divider} />}
          <div className={wide ? styles.wide : styles.item}>
            <span className={styles.label}>{label}</span>
            {content}
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  header: css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    padding: theme.spacing(1, 2),
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    minWidth: 0,
  }),
  item: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.25),
    minWidth: 0,
    wordBreak: 'break-word',
  }),
  wide: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1),
    flex: '1 1 100%',
    minWidth: 0,
  }),
  label: css({
    fontSize: theme.typography.bodySmall.fontSize,
    color: theme.colors.text.secondary,
  }),
  divider: css({
    alignSelf: 'stretch',
    width: 1,
    background: theme.colors.border.weak,
  }),
  muted: css({
    color: theme.colors.text.secondary,
  }),
});
