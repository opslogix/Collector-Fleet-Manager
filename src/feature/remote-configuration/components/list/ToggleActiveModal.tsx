import { useMutation } from '@tanstack/react-query';
import React from 'react';

import { ConfirmModal } from '@grafana/ui';

import { pipelineClient } from '../../../../api/transport';
import { Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { invalidatePipelineQueries, usePipeline } from '../../api/hooks';
import { ErrorAlert } from '../shared/ErrorAlert';

interface Props {
  pipeline: Pipeline;
  onClose: () => void;
}

export function ToggleActiveModal({ pipeline, onClose }: Props) {
  // UpdatePipeline is a full replace, so the write is built from a fresh read of the pipeline.
  const {
    data: fullPipeline,
    isLoading,
    isFetching,
    error: loadError,
    refetch,
  } = usePipeline(pipeline.id, {
    refetchOnMount: 'always',
  });
  const active = !!pipeline.enabled;
  const verb = active ? 'Deactivate' : 'Activate';

  const { mutate, isPending, error } = useMutation({
    mutationFn: (p: Pipeline) => pipelineClient.updatePipeline({ pipeline: { ...p, enabled: !active } }),
    onSuccess: async () => {
      await invalidatePipelineQueries();
      onClose();
    },
  });

  const canConfirm = !!pipeline.id && !!fullPipeline && !isPending && !isFetching;

  return (
    <ConfirmModal
      isOpen
      title={`${verb} pipeline "${pipeline.name}"?`}
      body={
        <>
          {active ? (
            <div>
              Collectors that currently run this pipeline will stop receiving it. <br /> You can switch it back on at
              any time.
            </div>
          ) : (
            <div>Every collector that matches this pipeline will start receiving it on its next poll.</div>
          )}
          <div role="status">
            {!pipeline.id && <div>The pipeline has no ID yet, so its state cannot be changed.</div>}
            {isLoading && <div>Fetching the latest copy of the pipeline&hellip;</div>}
          </div>
          {!!loadError && <ErrorAlert error={loadError} title="Could not load this pipeline" />}
          {!!error && <ErrorAlert error={error} title="Could not change the pipeline state" />}
        </>
      }
      confirmText={isPending ? 'Updating...' : isFetching ? 'Loading...' : verb}
      confirmVariant={active ? 'destructive' : 'primary'}
      dismissVariant="secondary"
      disabled={!canConfirm}
      onConfirm={async () => {
        if (!canConfirm) {
          return;
        }
        const { data: fresh, isError } = await refetch();
        if (!isError && fresh) {
          mutate(fresh);
        }
      }}
      onDismiss={onClose}
    />
  );
}
