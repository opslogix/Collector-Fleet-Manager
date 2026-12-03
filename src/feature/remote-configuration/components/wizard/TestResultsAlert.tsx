import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2, IconName } from '@grafana/data';
import { Alert, Icon, Tooltip, useStyles2 } from '@grafana/ui';

export interface TestResults {
  syntaxErrors: number;
  /** Not run (OpenTelemetry configurations are not parsed by the server). */
  syntaxSkippedReason?: string;
  /** Problems reported by the server's dry-run write (name, matchers, limits...). */
  validationErrors: string[];
}

type Status = 'pass' | 'fail' | 'skip';

interface Check {
  label: string;
  status: Status;
  icon: IconName;
  summary: string;
  tooltip?: string;
}

function buildChecks(r: TestResults): Check[] {
  const checks: Check[] = [];
  if (r.syntaxSkippedReason) {
    checks.push({
      label: 'Syntax',
      status: 'skip',
      icon: 'info-circle',
      summary: 'Not checked',
      tooltip: r.syntaxSkippedReason,
    });
  } else if (r.syntaxErrors > 0) {
    checks.push({
      label: 'Syntax',
      status: 'fail',
      icon: 'times-circle',
      summary: `${r.syntaxErrors} ${r.syntaxErrors === 1 ? 'error' : 'errors'}`,
    });
  } else {
    checks.push({ label: 'Syntax', status: 'pass', icon: 'check-circle', summary: 'Valid' });
  }
  if (r.validationErrors.length > 0) {
    checks.push({ label: 'Validation', status: 'fail', icon: 'times-circle', summary: 'Failed' });
  } else {
    checks.push({ label: 'Validation', status: 'pass', icon: 'check-circle', summary: 'No issues' });
  }
  return checks;
}

export function TestResultsAlert({ results }: { results: TestResults }) {
  const styles = useStyles2(getStyles);
  const failed = results.syntaxErrors > 0 || results.validationErrors.length > 0;
  const severity = failed ? 'error' : results.syntaxSkippedReason ? 'info' : 'success';
  const title = failed
    ? 'The test found problems'
    : results.syntaxSkippedReason
      ? 'Checks passed'
      : 'Everything checks out';
  const checks = buildChecks(results);
  const iconClass: Record<Status, string> = { pass: styles.pass, fail: styles.fail, skip: styles.skip };

  return (
    <Alert severity={severity} title={title}>
      <div className={styles.checks}>
        {checks.map((check) => {
          const row = (
            <div key={check.label} className={styles.check} tabIndex={check.tooltip ? 0 : undefined}>
              <Icon name={check.icon} className={iconClass[check.status]} />
              <span className={styles.label}>{check.label}</span>
              <span className={styles.summary}>{check.summary}</span>
            </div>
          );
          return check.tooltip ? (
            <Tooltip key={check.label} content={check.tooltip}>
              {row}
            </Tooltip>
          ) : (
            row
          );
        })}
      </div>
      {results.validationErrors.length > 0 && (
        <ul className={styles.errors}>
          {results.validationErrors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {results.syntaxErrors > 0 && (
        <p className={styles.hint}>Resolve the highlighted lines in the editor, then test again to unlock saving.</p>
      )}
    </Alert>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  checks: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5, 3),
    marginTop: theme.spacing(0.5),
  }),
  check: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
  label: css({
    fontWeight: theme.typography.fontWeightMedium,
  }),
  summary: css({
    color: theme.colors.text.secondary,
  }),
  errors: css({
    margin: theme.spacing(1, 0, 0, 2),
  }),
  hint: css({
    margin: theme.spacing(1, 0, 0),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  pass: css({ color: theme.colors.success.text }),
  fail: css({ color: theme.colors.error.text }),
  skip: css({ color: theme.colors.text.secondary }),
});
