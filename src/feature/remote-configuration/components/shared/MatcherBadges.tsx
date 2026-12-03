import { css, cx } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Badge, useStyles2 } from '@grafana/ui';

interface Props {
  matchers: string[];
  className?: string;
  /** Text when there are no matchers. */
  emptyText?: React.ReactNode;
  /** Show at most this many badges followed by "+N". */
  max?: number;
}

export function MatcherBadges({ matchers, className, emptyText = null, max }: Props) {
  const styles = useStyles2(getStyles);
  if (matchers.length === 0) {
    return <>{emptyText}</>;
  }
  const shown = max !== undefined ? matchers.slice(0, max) : matchers;
  const hidden = matchers.length - shown.length;
  return (
    <div className={cx(styles.wrapper, className)}>
      {shown.map((m) => (
        <Badge key={m} text={m} color="blue" className={styles.badge} />
      ))}
      {hidden > 0 && <Badge text={`+${hidden}`} color="darkgrey" tooltip={matchers.slice(shown.length).join(', ')} />}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    display: 'flex',
    flexWrap: 'wrap',
    gap: theme.spacing(0.5),
  }),
  badge: css({
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }),
});
