import { useMutation } from '@tanstack/react-query';
import React from 'react';

import { ConfirmModal } from '@grafana/ui';

import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { invalidatePipelineQueries } from '../../api/hooks';
import { ErrorAlert } from '../shared/ErrorAlert';
import { writePipeline } from './payload';
import { useWizard } from './wizardState';

interface Props {
  onClose: () => void;
  onSaved: (name: string) => void;
}

export function SaveConfigurationModal({ onClose, onSaved }: Props) {
  const { state } = useWizard();
  const { data, mode } = state;
  const canWrite = canWritePipelines();
  const activated = data.enabled && data.matchers.length > 0;
  const name = data.name.trim();

  const { mutate, isPending, error } = useMutation({
    mutationFn: () => writePipeline(data, mode, false),
    onSuccess: async (saved) => {
      await invalidatePipelineQueries();
      onSaved(saved.name);
    },
  });

  let message: string;
  if (data.matchers.length === 0) {
    message =
      'No matching rules are set, so this pipeline is stored as a draft. Collectors only receive it once you add rules.';
  } else if (!activated) {
    message = 'The pipeline is switched off. Saving it leaves every collector exactly as it is.';
  } else {
    message =
      mode === 'update'
        ? 'Matching collectors will start picking up your changes as soon as you save. Go ahead?'
        : 'Matching collectors will start picking up this pipeline as soon as you save. Go ahead?';
  }

  return (
    <ConfirmModal
      isOpen
      title={canWrite ? `Save pipeline "${name}"` : PIPELINE_WRITE_DENIED_TEXT}
      body={
        <>
          <div>{message}</div>
          {!!error && <ErrorAlert error={error} title="Saving failed" />}
        </>
      }
      confirmText={isPending ? 'Saving...' : 'Save'}
      confirmVariant="primary"
      dismissVariant="secondary"
      disabled={!canWrite || isPending}
      onConfirm={() => {
        if (canWrite) {
          mutate();
        }
      }}
      onDismiss={onClose}
    />
  );
}
