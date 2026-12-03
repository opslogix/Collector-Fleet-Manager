import React, { useState } from 'react';
import { useParams } from 'react-router-dom';

import { PluginPage } from '@grafana/runtime';
import { Button, LoadingPlaceholder } from '@grafana/ui';

import { usePipeline } from '../api/hooks';
import { ErrorAlert } from '../components/shared/ErrorAlert';
import { WizardPage } from '../components/wizard/WizardPage';
import { draftFromPipeline, initialEditState } from '../components/wizard/wizardState';
import { remoteConfigurationPageNav, renderFleetTitle } from './pageNav';

const TITLE = 'Edit pipeline';

function UpdateConfigurationPage({ id }: { id: string }) {
  // UpdatePipeline is a full replace, so the wizard is only seeded from a read made after this page
  // mounted (never from a stale cache entry). Once mounted, the wizard keeps its own state, so a
  // later background refetch cannot overwrite unsaved edits.
  const [mountedAt] = useState(() => Date.now());
  const { data, dataUpdatedAt, error, isFetching, refetch } = usePipeline(id, { refetchOnMount: 'always' });

  if (data && dataUpdatedAt >= mountedAt) {
    return <WizardPage initialState={initialEditState('update', draftFromPipeline(data, 'update'))} title={TITLE} />;
  }
  return (
    <PluginPage renderTitle={renderFleetTitle} pageNav={remoteConfigurationPageNav(TITLE)}>
      {error && !isFetching ? (
        <ErrorAlert error={error} title="Could not load this pipeline">
          <Button variant="secondary" size="sm" icon="sync" onClick={() => refetch()}>
            Retry
          </Button>
        </ErrorAlert>
      ) : (
        <LoadingPlaceholder text="Fetching pipeline" />
      )}
    </PluginPage>
  );
}

export default function UpdateConfiguration() {
  const { id = '' } = useParams<{ id: string }>();
  // Keyed on the id so each pipeline gets a fresh mount (and a fresh read).
  return <UpdateConfigurationPage key={id} id={id} />;
}
