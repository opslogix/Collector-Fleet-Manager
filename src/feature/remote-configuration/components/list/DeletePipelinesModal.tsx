import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, Modal, Stack, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { pipelineClient } from '../../../../api/transport';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { invalidatePipelineQueries } from '../../api/hooks';

const CHUNK_SIZE = 100;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

interface Props {
  pipelines: Pipeline[];
  onClose: () => void;
  /** Called with the names that were deleted. */
  onDeleted: (names: string[]) => void;
}

export function DeletePipelinesModal({ pipelines, onClose, onDeleted }: Props) {
  const styles = useStyles2(getStyles);
  const [isPending, setIsPending] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<{ deleted: number; failed: number; errors: string[] } | null>(null);
  const count = pipelines.length;

  const onConfirm = async () => {
    const ids = pipelines.map((p) => p.id).filter((id): id is string => !!id);
    setIsPending(true);
    setResult(null);
    setDone(0);
    const deletedIds = new Set<string>();
    const errors = new Set<string>();
    let failed = 0;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const chunk = ids.slice(i, i + CHUNK_SIZE);
      try {
        await pipelineClient.bulkDeletePipelines({ ids: chunk });
        chunk.forEach((id) => deletedIds.add(id));
      } catch (e) {
        failed += chunk.length;
        errors.add(errorMessage(e));
      }
      setDone(Math.min(ids.length, i + chunk.length));
    }
    setIsPending(false);
    await invalidatePipelineQueries();
    const deletedNames = pipelines.filter((p) => p.id && deletedIds.has(p.id)).map((p) => p.name);
    onDeleted(deletedNames);
    if (failed === 0) {
      onClose();
      return;
    }
    setResult({ deleted: deletedNames.length, failed, errors: Array.from(errors) });
  };

  const progress = count > 0 ? Math.round((done / count) * 100) : 0;

  return (
    <Modal
      isOpen
      title={`Delete ${count} pipeline${count === 1 ? '' : 's'}`}
      closeOnEscape={!isPending}
      closeOnBackdropClick={!isPending}
      onDismiss={() => !isPending && onClose()}
    >
      <div className={styles.body}>
        <p>
          {count === 1 ? 'The selected pipeline' : `All ${count} selected pipelines`} will be removed for good, and any
          collector running {count === 1 ? 'it' : 'them'} will drop {count === 1 ? 'it' : 'them'} on its next poll.
        </p>
        <p>This cannot be reversed.</p>
        {isPending && (
          <div
            className={styles.progress}
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className={styles.progressBar} style={{ width: `${progress}%` }} />
            <span className={styles.progressText}>
              Removed {done} of {count}
            </span>
          </div>
        )}
        {result && result.deleted > 0 && (
          <Alert severity="warning" title="Some deletions failed" onRemove={() => setResult(null)}>
            {plural(result.deleted, 'pipeline')} removed; {plural(result.failed, 'pipeline')} could not be removed.{' '}
            {result.errors.join('; ')}
          </Alert>
        )}
        {result && result.deleted === 0 && (
          <Alert severity="error" title="Nothing was deleted" onRemove={() => setResult(null)}>
            {plural(result.failed, 'pipeline')} could not be removed. {result.errors.join('; ')}
          </Alert>
        )}
      </div>
      <Modal.ButtonRow>
        <Stack justifyContent="flex-end">
          <Button variant="secondary" fill="outline" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={isPending} aria-busy={isPending}>
            {isPending ? 'Deleting...' : 'Delete'}
          </Button>
        </Stack>
      </Modal.ButtonRow>
    </Modal>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  body: css({
    marginBottom: theme.spacing(2),
  }),
  progress: css({
    position: 'relative',
    height: theme.spacing(3),
    margin: theme.spacing(2, 0),
    background: theme.colors.background.secondary,
    borderRadius: theme.shape.radius.default,
    overflow: 'hidden',
  }),
  progressBar: css({
    position: 'absolute',
    inset: 0,
    right: 'auto',
    background: theme.colors.error.main,
    transition: 'width 200ms ease',
  }),
  progressText: css({
    position: 'relative',
    display: 'block',
    textAlign: 'center',
    lineHeight: theme.spacing(3),
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
