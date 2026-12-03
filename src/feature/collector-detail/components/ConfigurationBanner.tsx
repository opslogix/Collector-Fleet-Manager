import { css } from '@emotion/css';
import React, { useEffect, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Collapse, useStyles2 } from '@grafana/ui';

import { pluralize } from '../../collector-list/utils/countText';
import { ConfigurationBannerModel } from '../utils/remoteConfigStatus';

const SUCCESS_AUTO_HIDE_MS = 10_000;
const MAX_DISMISSED = 100;
/** Dismissed success banners, per collector, remembered for the configs they were shown for. */
const dismissed = new Map<string, string>();

interface Props {
  model: ConfigurationBannerModel | null;
  collectorId: string;
  /** Identity of the configs the banner describes; a change re-shows a dismissed banner. */
  configKey: string;
}

export function ConfigurationBanner({ model, collectorId, configKey }: Props) {
  const styles = useStyles2(getStyles);
  // Config key the banner was hidden for (dismissed or auto-hidden); a new key shows it again.
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const [isErrorOpen, setIsErrorOpen] = useState(true);
  const hidden = hiddenFor === configKey || dismissed.get(collectorId) === configKey;

  const dismiss = () => {
    if (dismissed.size >= MAX_DISMISSED && !dismissed.has(collectorId)) {
      const oldest = dismissed.keys().next().value;
      if (oldest !== undefined) {
        dismissed.delete(oldest);
      }
    }
    dismissed.set(collectorId, configKey);
    setHiddenFor(configKey);
  };

  const isSuccess = model?.kind === 'success';
  useEffect(() => {
    if (!isSuccess) {
      return;
    }
    const timer = setTimeout(() => setHiddenFor(configKey), SUCCESS_AUTO_HIDE_MS);
    return () => clearTimeout(timer);
  }, [isSuccess, configKey]);

  if (!model) {
    return null;
  }

  if (model.dismissible) {
    return hidden ? null : (
      <Alert severity={model.severity} title={model.title} elevated onRemove={dismiss} bottomSpacing={0}>
        {model.description && <div>{model.description}</div>}
      </Alert>
    );
  }

  const errors = model.errors ?? [];
  return (
    <Alert severity={model.severity} title={model.title} elevated bottomSpacing={0}>
      {model.description && <div className={styles.description}>{model.description}</div>}
      {errors.length > 0 && (
        <div className={styles.description}>
          <p className={styles.subHead}>
            Fix the problems below; until then the collector keeps rejecting the server configuration.
          </p>
          <Collapse
            label={`${errors.length} ${pluralize(errors.length, 'error')}`}
            isOpen={isErrorOpen}
            onToggle={() => setIsErrorOpen(!isErrorOpen)}
            className={styles.errorCollapse}
          >
            <div className={styles.errors}>
              {errors.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </Collapse>
        </div>
      )}
    </Alert>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  description: css({ maxHeight: 240, overflowY: 'auto', '& > p': { margin: 0 } }),
  subHead: css({ '&&': { margin: 0, marginBottom: theme.spacing(1), color: theme.colors.text.secondary } }),
  errorCollapse: css({
    '&&': {
      marginTop: theme.spacing(1),
      backgroundColor: 'transparent',
      border: `1px solid ${theme.colors.border.weak}`,
    },
  }),
  errors: css({
    fontFamily: theme.typography.fontFamilyMonospace,
    fontSize: theme.typography.bodySmall.fontSize,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    '& p': { marginBottom: theme.spacing(1) },
  }),
});
