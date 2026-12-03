import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { PluginPage } from '@grafana/runtime';
import { Button, LoadingPlaceholder } from '@grafana/ui';

import { usePipeline } from '../api/hooks';
import { ErrorAlert } from '../components/shared/ErrorAlert';
import { WizardPage } from '../components/wizard/WizardPage';
import { draftFromPipeline, initialCreateState, initialEditState } from '../components/wizard/wizardState';
import { duplicateParam } from '../utils/pipelines';
import { remoteConfigurationPageNav, renderFleetTitle } from './pageNav';

function DuplicateConfiguration({ id }: { id: string }) {
  const [mountedAt] = useState(() => Date.now());
  const { data, dataUpdatedAt, error, isFetching, refetch } = usePipeline(id, { refetchOnMount: 'always' });

  if (data && dataUpdatedAt >= mountedAt) {
    return <WizardPage initialState={initialEditState('create', draftFromPipeline(data, 'create'))} />;
  }
  return (
    <PluginPage renderTitle={renderFleetTitle} pageNav={remoteConfigurationPageNav('Loading...')}>
      {error && !isFetching ? (
        <ErrorAlert error={error} title="Could not load the pipeline you want to copy">
          <Button variant="secondary" size="sm" icon="sync" onClick={() => refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      ) : (
        <LoadingPlaceholder text="Fetching the pipeline to copy..." />
      )}
    </PluginPage>
  );
}

/** Create wizard; `?duplicate=<id>` starts from a copy of an existing pipeline. */
const CreateConfiguration = () => {
  const [params] = useSearchParams();
  const duplicateId = params.get(duplicateParam);
  if (duplicateId) {
    return <DuplicateConfiguration key={duplicateId} id={duplicateId} />;
  }
  return <WizardPage initialState={initialCreateState()} />;
};

export default CreateConfiguration;
