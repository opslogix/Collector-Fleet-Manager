import React, { useReducer } from 'react';

import { locationService, PluginPage } from '@grafana/runtime';

import { REMOTE_CONFIGURATION_URL } from '../../../../constants';
import { remoteConfigurationPageNav, renderFleetTitle } from '../../pages/pageNav';
import { buildPipelineDrawerUrl } from '../../utils/pipelines';
import { ConfigurationWizard } from './ConfigurationWizard';
import { wizardReducer, WizardState } from './wizardState';

interface Props {
  /** Used only on mount: later changes (e.g. a background refetch) never overwrite unsaved edits. */
  initialState: WizardState;
  /** Breadcrumb text; defaults to the current step name. */
  title?: string;
}

/** Full-page wizard with the "Fleet Management > Remote Configuration > <step>" breadcrumb. */
export function WizardPage({ initialState, title }: Props) {
  const [state, dispatch] = useReducer(wizardReducer, initialState);
  return (
    <PluginPage
      renderTitle={renderFleetTitle}
      pageNav={remoteConfigurationPageNav(title ?? state.steps[state.step]?.name ?? 'New pipeline')}
    >
      <ConfigurationWizard
        state={state}
        dispatch={dispatch}
        onClose={() => locationService.push(REMOTE_CONFIGURATION_URL)}
        onSaved={(name) => locationService.push(buildPipelineDrawerUrl(name))}
      />
    </PluginPage>
  );
}
