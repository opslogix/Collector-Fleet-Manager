import { useMutation } from '@tanstack/react-query';
import React from 'react';

import { Alert, ConfirmModal } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { collectorClient } from '../../../../api/transport';
import { Collector } from '../../../../gen/collector/v2/collector_pb';
import { invalidateCollectors } from '../../hooks/listPolling';
import { getCollectorDisplay } from '../../utils/collector';

interface Props {
  collector: Pick<Collector, 'id' | 'name'>;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteCollectorModal({ collector, onClose, onDeleted }: Props) {
  const mutation = useMutation({
    mutationFn: () => collectorClient.deleteCollector({ id: collector.id }),
    onSuccess: () => {
      invalidateCollectors();
      onDeleted?.();
      onClose();
    },
  });

  return (
    <ConfirmModal
      isOpen
      title={`Delete '${getCollectorDisplay(collector).primary}'?`}
      body={
        <>
          <div>
            The collector disappears from the inventory and every remote attribute set on it is lost.
            <br />
            Go ahead?
          </div>
          {mutation.error && (
            <Alert severity="error" title="Could not delete the collector">
              {errorMessage(mutation.error)}
            </Alert>
          )}
        </>
      }
      confirmText={mutation.isPending ? 'Deleting...' : 'Delete'}
      confirmVariant="destructive"
      dismissVariant="secondary"
      onConfirm={() => mutation.mutate()}
      onDismiss={onClose}
    />
  );
}
