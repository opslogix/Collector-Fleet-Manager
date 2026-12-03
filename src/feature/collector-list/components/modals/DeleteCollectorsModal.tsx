import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, Modal, Stack, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { collectorClient, fleetClient } from '../../../../api/transport';
import { invalidateCollectors } from '../../hooks/listPolling';
import { useChunkedBulk } from '../../hooks/useChunkedBulk';
import { pluralizeWithCount } from '../../utils/countText';
import { BulkProgressBar } from './BulkProgressBar';
import { BulkTarget, bulkTargetCount } from './bulkTarget';

interface Props {
  target: BulkTarget;
  onClose: () => void;
  /** Called after the action: with the ids that failed (empty on full success). */
  onDone: (failedIds: string[]) => void;
}

export function DeleteCollectorsModal({ target, onClose, onDone }: Props) {
  const styles = useStyles2(getStyles);
  const { run, runOnce, progress } = useChunkedBulk();
  const [error, setError] = useState<string>();
  const [partial, setPartial] = useState<{ success: number; failed: number }>();
  const count = bulkTargetCount(target);

  const onConfirm = async () => {
    setError(undefined);
    setPartial(undefined);
    if (target.kind === 'filter') {
      try {
        await runOnce(() =>
          fleetClient.removeCollectors({
            filter: target.filter,
            skipIds: target.excludeIds,
            expectedTotal: target.expectedCount,
          })
        );
        invalidateCollectors();
        onDone([]);
        onClose();
      } catch (err) {
        setError(errorMessage(err));
      }
      return;
    }

    const outcome = await run(target.ids, (ids) => collectorClient.bulkDeleteCollectors({ ids }));
    invalidateCollectors();
    if (outcome.failedIds.length === 0) {
      onDone([]);
      onClose();
    } else if (outcome.successCount > 0) {
      onDone(outcome.failedIds);
      setPartial({ success: outcome.successCount, failed: outcome.failedIds.length });
    } else {
      setError(
        `${pluralizeWithCount(outcome.failedIds.length, 'collector')} could not be deleted. ${errorMessage(outcome.firstError)}`
      );
    }
  };

  const busy = progress.isPending;
  return (
    <Modal
      isOpen
      title={`Delete collectors${count !== undefined ? ` (${count})` : ''}`}
      closeOnEscape={!busy}
      closeOnBackdropClick={!busy}
      onDismiss={busy ? undefined : onClose}
    >
      <div className={styles.body}>
        <p>The selected collectors disappear from the inventory, together with every remote attribute set on them.</p>
        <p>Go ahead?</p>
        <BulkProgressBar action="Deleting" progress={progress} />
        {partial && (
          <Alert severity="warning" title="Only partly done" onRemove={() => setPartial(undefined)}>
            {pluralizeWithCount(partial.success, 'collector')} removed;{' '}
            {pluralizeWithCount(partial.failed, 'collector')} could not be removed.
          </Alert>
        )}
        {error && (
          <Alert severity="error" title="Deletion failed" onRemove={() => setError(undefined)}>
            {error}
          </Alert>
        )}
      </div>
      <Modal.ButtonRow>
        <Stack justifyContent="flex-end">
          <Button variant="secondary" fill="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={busy} aria-busy={busy}>
            {busy ? 'Deleting...' : 'Delete'}
          </Button>
        </Stack>
      </Modal.ButtonRow>
    </Modal>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  body: css({ marginBottom: theme.spacing(2) }),
});
