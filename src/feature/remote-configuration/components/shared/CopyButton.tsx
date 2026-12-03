import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { ClipboardButton, useStyles2 } from '@grafana/ui';

/** Copy-to-clipboard button floating in the top-right corner of a code editor. */
export function CopyButton({ text }: { text: string }) {
  const styles = useStyles2(getStyles);
  return (
    <div className={styles.wrapper}>
      <ClipboardButton icon="copy" size="sm" variant="secondary" fill="outline" getText={() => text}>
        Copy
      </ClipboardButton>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    position: 'absolute',
    top: theme.spacing(1),
    right: theme.spacing(3),
    zIndex: 2,
  }),
});
