import { css, cx } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Badge, useStyles2 } from '@grafana/ui';

import { RESERVED_ATTRIBUTE_PREFIX } from '../constants';

interface Props {
  attributes: Record<string, string>;
  /** Blue for remote attributes, grey for local ones. */
  color: 'blue' | 'grey';
  /** Where the attribute comes from, shown under the full value in the tooltip. */
  source?: string;
  className?: string;
}

export function AttributeBadges({ attributes, color, source, className }: Props) {
  const styles = useStyles2(getStyles);
  return (
    <>
      {Object.entries(attributes)
        .filter(([key]) => !key.startsWith(RESERVED_ATTRIBUTE_PREFIX))
        .map(([key, value]) => {
          const text = `${key}=${value}`;
          return (
            <Badge
              key={text}
              text={text}
              color="blue"
              className={cx(styles.badge, color === 'grey' && styles.grey, className)}
              tooltip={
                source ? (
                  <div className={styles.tooltip}>
                    <div>{text}</div>
                    <div className={styles.tooltipSource}>{source}</div>
                  </div>
                ) : undefined
              }
            />
          );
        })}
    </>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  badge: css({
    marginRight: theme.spacing(0.5),
    marginBottom: theme.spacing(0.5),
    width: 'fit-content',
    maxWidth: theme.spacing(40),
    overflowWrap: 'anywhere',
  }),
  grey: css({
    '&&': {
      backgroundColor: theme.colors.background.secondary,
      borderColor: theme.colors.border.medium,
      color: theme.colors.text.primary,
    },
  }),
  tooltip: css({ overflowWrap: 'anywhere' }),
  tooltipSource: css({ color: theme.colors.text.secondary }),
});
