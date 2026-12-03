import { css, cx } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Tooltip, useStyles2 } from '@grafana/ui';

export function AuthorCell({ author, className }: { author?: string; className?: string }) {
  const styles = useStyles2(getStyles);
  if (!author) {
    return (
      <Tooltip content="No author was captured for this change.">
        <span className={cx(styles.unknown, className)} tabIndex={0}>
          —
        </span>
      </Tooltip>
    );
  }
  return <span className={className}>{author}</span>;
}

const getStyles = (theme: GrafanaTheme2) => ({
  unknown: css({
    color: theme.colors.text.secondary,
  }),
});
