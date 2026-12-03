import { useMutation } from '@tanstack/react-query';
import React from 'react';

import { ConfirmModal } from '@grafana/ui';

import { pipelineClient } from '../../../../api/transport';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { invalidatePipelineQueries } from '../../api/hooks';
import { ErrorAlert } from '../shared/ErrorAlert';

interface Props {
  pipeline: Pipeline;
  onClose: () => void;
  onDeleted?: () => void;
}

export function DeleteConfigurationModal({ pipeline, onClose, onDeleted }: Props) {
  const { mutate, isPending, error } = useMutation({
    mutationFn: (id: string) => pipelineClient.deletePipeline({ id }),
    onSuccess: async () => {
      await invalidatePipelineQueries();
      onDeleted?.();
      onClose();
    },
  });

  return (
    <ConfirmModal
      isOpen
      title={`Delete pipeline "${pipeline.name}"?`}
      body={
        <>
          <div>
            The pipeline will be removed for good, and any collector running it will drop it on its next poll. This
            cannot be reversed.
          </div>
          {!pipeline.id && <div>The pipeline has no ID yet, so it cannot be removed.</div>}
          {!!error && <ErrorAlert error={error} title="Could not delete the pipeline" />}
        </>
      }
      confirmText={isPending ? 'Deleting...' : 'Delete'}
      confirmVariant="destructive"
      dismissVariant="secondary"
      disabled={isPending || !pipeline.id}
      onConfirm={() => {
        if (pipeline.id) {
          mutate(pipeline.id);
        }
      }}
      onDismiss={onClose}
    />
  );
}
