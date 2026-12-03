import { css, cx } from '@emotion/css';
import { useMutation } from '@tanstack/react-query';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Badge, Button, CollapsableSection, Icon, Modal, Stack, useStyles2 } from '@grafana/ui';

import { pipelineClient } from '../../../../api/transport';
import { canWritePipelines } from '../../../common/utils/permissions';
import { HistoryEntry } from '../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { invalidatePipelineQueries } from '../../api/hooks';
import { quoteMatchers } from '../../utils/matchers';
import { ConfigEditor } from '../editor/ConfigEditor';
import { ErrorAlert } from '../shared/ErrorAlert';
import { MatcherBadges } from '../shared/MatcherBadges';
import { StatsDisplay } from './StatsDisplay';

type Choice = 'revision' | 'live';

interface Props {
  revision: HistoryEntry;
  /** The current pipeline; undefined when it has been deleted (restore then recreates it). */
  livePipeline?: Pipeline;
  liveRevisionId?: string;
  onClose: () => void;
  onRestored: (name: string) => void;
}

function ChoiceCard({
  selected,
  onSelect,
  title,
  live,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  live?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles2(getStyles);
  return (
    <button
      type="button"
      className={cx(styles.card, selected && styles.cardSelected)}
      onClick={onSelect}
      aria-pressed={selected}
    >
      <div className={styles.cardHeader}>
        <span>
          {title} {live && <Badge text="Live" color="green" className={styles.liveBadge} />}
        </span>
        <span className={cx(styles.check, selected && styles.checkSelected)}>{selected && <Icon name="check" />}</span>
      </div>
      <div className={styles.cardBody}>{children}</div>
    </button>
  );
}

export function RestoreModal({ revision, livePipeline, liveRevisionId, onClose, onRestored }: Props) {
  const styles = useStyles2(getStyles);
  const [configOpen, setConfigOpen] = useState(true);
  const [attributesOpen, setAttributesOpen] = useState(true);
  const [nameOpen, setNameOpen] = useState(true);
  const [attributesChoice, setAttributesChoice] = useState<Choice>('revision');
  const [nameChoice, setNameChoice] = useState<Choice>('revision');
  const snapshot = revision.snapshot;
  const recreate = !livePipeline;
  const revisionMatchers = snapshot?.matchers ?? [];
  const liveMatchers = livePipeline?.matchers ?? [];
  const namesDiffer = !!livePipeline && !!snapshot && snapshot.name !== livePipeline.name;

  const { mutate, isPending, error } = useMutation({
    mutationFn: async () => {
      if (!snapshot) {
        throw new Error('There is no configuration stored in this revision.');
      }
      if (recreate) {
        // The pipeline was deleted: recreate it from the snapshot.
        return pipelineClient.createPipeline({
          pipeline: {
            name: snapshot.name,
            contents: snapshot.contents,
            matchers: quoteMatchers(snapshot.matchers),
            enabled: snapshot.enabled,
            configType: snapshot.configType,
            metadata: snapshot.metadata ?? {},
          },
        });
      }
      // UpdatePipeline is a full replace: start from a fresh read of the live pipeline.
      const current = await pipelineClient.getPipeline({ id: livePipeline!.id! });
      return pipelineClient.updatePipeline({
        pipeline: {
          ...current,
          name: nameChoice === 'revision' ? snapshot.name : current.name,
          contents: snapshot.contents,
          matchers: quoteMatchers(attributesChoice === 'revision' ? snapshot.matchers : current.matchers),
        },
      });
    },
    onSuccess: async (saved) => {
      await invalidatePipelineQueries();
      onRestored(saved.name);
    },
  });

  const willUnassign = attributesChoice === 'revision' && revisionMatchers.length === 0 && liveMatchers.length > 0;

  return (
    <Modal title="Roll back to this revision" isOpen onDismiss={onClose} className={styles.modal}>
      {!!error && <ErrorAlert error={error} title="The rollback failed" />}
      {recreate && (
        <Alert severity="info" title="The pipeline no longer exists">
          Going ahead brings &quot;{snapshot?.name}&quot; back as a new pipeline, using the configuration and matching
          attributes shown here.
        </Alert>
      )}
      {!snapshot?.contents && <Alert severity="warning" title="There is no configuration stored in this revision." />}

      <CollapsableSection label="Configuration" isOpen={configOpen} onToggle={() => setConfigOpen(!configOpen)}>
        <Stack direction="column" gap={1}>
          <StatsDisplay revision={revision} />
          <ConfigEditor value={snapshot?.contents ?? ''} configType={snapshot?.configType} readOnly height={300} />
        </Stack>
      </CollapsableSection>

      {!recreate && (
        <CollapsableSection
          label="Matching attributes"
          isOpen={attributesOpen}
          onToggle={() => setAttributesOpen(!attributesOpen)}
        >
          <p className={styles.description}>
            Decide which set of rules the pipeline keeps after the rollback. These rules control which collectors pick
            it up.
          </p>
          <div className={styles.cards}>
            <ChoiceCard
              title={`Revision ID ${revision.revisionId}`}
              selected={attributesChoice === 'revision'}
              onSelect={() => setAttributesChoice('revision')}
            >
              <MatcherBadges matchers={revisionMatchers} emptyText={<i>No rules</i>} />
            </ChoiceCard>
            <ChoiceCard
              title={`Revision ID ${liveRevisionId ?? ''}`}
              live
              selected={attributesChoice === 'live'}
              onSelect={() => setAttributesChoice('live')}
            >
              <MatcherBadges matchers={liveMatchers} emptyText={<i>No rules</i>} />
            </ChoiceCard>
          </div>
          {willUnassign && (
            <Alert severity="warning" title="No collector will receive the pipeline">
              The chosen revision has no rules, so every collector currently running it will drop it.
            </Alert>
          )}
        </CollapsableSection>
      )}

      {namesDiffer && (
        <CollapsableSection label="Name" isOpen={nameOpen} onToggle={() => setNameOpen(!nameOpen)}>
          <p className={styles.description}>
            The name changed between these revisions. Keep the current one, or go back to the name the pipeline had at
            that point.
          </p>
          <div className={styles.cards}>
            <ChoiceCard
              title={`Revision ID ${revision.revisionId}`}
              selected={nameChoice === 'revision'}
              onSelect={() => setNameChoice('revision')}
            >
              {snapshot?.name}
            </ChoiceCard>
            <ChoiceCard
              title={`Revision ID ${liveRevisionId ?? ''}`}
              live
              selected={nameChoice === 'live'}
              onSelect={() => setNameChoice('live')}
            >
              {livePipeline?.name}
            </ChoiceCard>
          </div>
        </CollapsableSection>
      )}

      <Modal.ButtonRow>
        <Button variant="secondary" fill="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={isPending || !snapshot?.contents || !canWritePipelines()}
          onClick={() => mutate()}
        >
          {isPending ? 'Rolling back...' : 'Restore'}
        </Button>
      </Modal.ButtonRow>
    </Modal>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  modal: css({
    width: '80vw',
    maxWidth: 1200,
  }),
  description: css({
    color: theme.colors.text.secondary,
    marginBottom: theme.spacing(2),
  }),
  cards: css({
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  }),
  card: css({
    all: 'unset',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
    padding: theme.spacing(2),
    cursor: 'pointer',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    '&:hover': {
      borderColor: theme.colors.border.strong,
    },
    '&:focus-visible': {
      outline: `2px solid ${theme.colors.primary.main}`,
    },
  }),
  cardSelected: css({
    borderColor: theme.colors.success.border,
  }),
  cardHeader: css({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    color: theme.colors.text.secondary,
  }),
  cardBody: css({
    wordBreak: 'break-word',
  }),
  liveBadge: css({
    marginLeft: theme.spacing(1),
  }),
  check: css({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 18,
    height: 18,
    border: `1px solid ${theme.colors.border.medium}`,
    borderRadius: theme.shape.radius.default,
  }),
  checkSelected: css({
    borderColor: theme.colors.success.main,
    color: theme.colors.success.text,
  }),
});
