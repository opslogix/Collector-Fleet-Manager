import { css, cx } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Icon, Stack, useStyles2 } from '@grafana/ui';

import { useWizard } from './wizardState';

/** Numbered step indicator rendered above the wizard body. */
export function WizardHeader() {
  const styles = useStyles2(getStyles);
  const { state, dispatch } = useWizard();
  const visible = Object.entries(state.steps)
    .filter(([, s]) => s.visible)
    .map(([key, step]) => ({ key: Number(key), step }));

  return (
    <nav className={styles.container} aria-label="Wizard progress">
      <Stack direction="row" wrap="wrap" alignItems="center" justifyContent="center" gap={1}>
        {visible.map(({ key, step }, index) => {
          const active = state.step === key;
          const clickable = !active && step.enabled;
          return (
            <React.Fragment key={step.name}>
              <span className={cx(styles.step, active && styles.active)} aria-current={active ? 'step' : undefined}>
                <span className={styles.circle}>
                  {step.done && !active ? <Icon name="check" className={styles.check} /> : index + 1}
                </span>
                <button
                  type="button"
                  className={cx(styles.name, clickable && styles.link)}
                  onClick={() => clickable && dispatch({ type: 'setStep', step: key })}
                  disabled={!clickable && !active}
                >
                  {step.name}
                </button>
              </span>
              {index !== visible.length - 1 && <span className={styles.spacer}>.....</span>}
            </React.Fragment>
          );
        })}
      </Stack>
    </nav>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    backgroundColor: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.medium}`,
    borderRadius: theme.shape.radius.default,
    padding: theme.spacing(1.5),
  }),
  step: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
    color: theme.colors.text.secondary,
  }),
  active: css({
    color: theme.colors.text.primary,
    '& > span': {
      color: theme.colors.text.primary,
      borderColor: theme.colors.text.primary,
    },
  }),
  circle: css({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 24,
    height: 24,
    borderRadius: theme.shape.radius.circle,
    fontSize: 12,
    border: `1px solid ${theme.colors.border.strong}`,
    background: theme.colors.background.secondary,
  }),
  check: css({
    color: theme.colors.success.text,
  }),
  name: css({
    all: 'unset',
    color: 'inherit',
    cursor: 'default',
  }),
  link: css({
    cursor: 'pointer',
    '&:hover': {
      textDecoration: 'underline',
    },
    '&:focus-visible': {
      outline: `2px solid ${theme.colors.primary.main}`,
    },
  }),
  spacer: css({
    position: 'relative',
    top: -4,
    color: theme.colors.text.secondary,
  }),
});
