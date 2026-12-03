import { css } from '@emotion/css';
import React, { Dispatch, useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, Icon, useStyles2 } from '@grafana/ui';

import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { getSourceLabel, isPipelineSourceReadOnly, managedSourceBannerText } from '../../utils/pipelines';
import { DefineConfiguration } from './DefineConfiguration';
import { MatchToCollectors } from './MatchToCollectors';
import { SaveConfigurationModal } from './SaveConfigurationModal';
import { SelectConfiguration } from './SelectConfiguration';
import { WizardHeader } from './WizardHeader';
import {
  DEFINE_CONFIGURATION,
  MATCH_TO_COLLECTORS,
  SELECT_CONFIGURATION,
  WizardAction,
  WizardContext,
  WizardState,
} from './wizardState';

interface Props {
  state: WizardState;
  dispatch: Dispatch<WizardAction>;
  onClose: () => void;
  onSaved: (name: string) => void;
}

export function ConfigurationWizard({ state, dispatch, onClose, onSaved }: Props) {
  const styles = useStyles2(getStyles);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const contextValue = useMemo(() => ({ state, dispatch }), [state, dispatch]);
  const canWrite = canWritePipelines();

  const { step, steps, tested, data } = state;
  const current = steps[step];
  const hasNext = !!steps[step + 1]?.visible;
  const hasPrev = !!steps[step - 1]?.visible;
  const readOnlySource = isPipelineSourceReadOnly(data);
  const sourceLabel = getSourceLabel(data);

  return (
    <WizardContext.Provider value={contextValue}>
      <div className={styles.container} data-testid="wizard-container">
        <WizardHeader />
        {readOnlySource && sourceLabel && (
          <Alert severity="info" title={managedSourceBannerText(sourceLabel)} className={styles.banner} />
        )}

        <div className={styles.content}>
          {step === SELECT_CONFIGURATION && <SelectConfiguration />}
          {step === DEFINE_CONFIGURATION && <DefineConfiguration readOnly={readOnlySource} />}
          {step === MATCH_TO_COLLECTORS && <MatchToCollectors readOnly={readOnlySource} />}
        </div>

        <div className={styles.footer} data-testid="wizard-footer">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {hasPrev && (
            <Button variant="secondary" onClick={() => dispatch({ type: 'prev' })}>
              Back
            </Button>
          )}
          <Button
            variant={hasNext ? 'secondary' : 'primary'}
            disabled={!tested || readOnlySource || !canWrite}
            tooltip={!canWrite ? PIPELINE_WRITE_DENIED_TEXT : undefined}
            onClick={() => setShowSaveModal(true)}
          >
            {data.matchers.length === 0 ? 'Save draft' : 'Save'}
          </Button>
          {hasNext && (
            <Button disabled={!current?.done} onClick={() => dispatch({ type: 'next' })}>
              Next
            </Button>
          )}
          {step === DEFINE_CONFIGURATION && !tested && (
            <span className={styles.hint}>
              <Icon name="info-circle" size="sm" />
              Saving unlocks after a successful test
            </span>
          )}
        </div>

        {showSaveModal && (
          <SaveConfigurationModal
            onClose={() => setShowSaveModal(false)}
            onSaved={(name) => {
              setShowSaveModal(false);
              onSaved(name);
            }}
          />
        )}
      </div>
    </WizardContext.Provider>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
    minHeight: `calc(100vh - ${theme.spacing(24)})`,
  }),
  banner: css({
    marginBottom: 0,
  }),
  content: css({
    flex: 1,
    minHeight: 0,
    padding: theme.spacing(0, 0.5),
  }),
  footer: css({
    position: 'sticky',
    bottom: 0,
    zIndex: theme.zIndex.navbarFixed,
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1, 2),
    padding: theme.spacing(1, 0),
    background: theme.colors.background.primary,
    borderTop: `1px solid ${theme.colors.border.weak}`,
  }),
  hint: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
