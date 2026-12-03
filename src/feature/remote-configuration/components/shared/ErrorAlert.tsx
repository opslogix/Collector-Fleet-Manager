import React from 'react';

import { Alert } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { describeWriteError } from '../../utils/pipelines';

interface Props {
  error: unknown;
  title: string;
  children?: React.ReactNode;
  onRemove?: () => void;
}

export function ErrorAlert({ error, title, children, onRemove }: Props) {
  const hint = describeWriteError(error);
  return (
    <Alert severity="error" title={title} onRemove={onRemove}>
      <div>{errorMessage(error)}</div>
      {hint && <div>{hint}</div>}
      {children}
    </Alert>
  );
}
