import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { useStyles2 } from '@grafana/ui';

import { BulkProgress } from '../../hooks/useChunkedBulk';

export function BulkProgressBar({ action, progress }: { action: string; progress: BulkProgress }) {
  const styles = useStyles2(getStyles);
  if (!progress.isPending || progress.totalChunks <= 1) {
    return null;
  }
  const percent = Math.round((progress.completedChunks / progress.totalChunks) * 100);
  return (
    <div className={styles.container} role="status" aria-live="polite">
      <div className={styles.text}>
        {action}… batch {Math.min(progress.completedChunks + 1, progress.totalChunks)} of {progress.totalChunks}
      </div>
      <div className={styles.track} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className={styles.bar} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({ margin: theme.spacing(2, 0) }),
  text: css({ color: theme.colors.text.secondary, marginBottom: theme.spacing(0.5) }),
  track: css({
    height: 6,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    overflow: 'hidden',
  }),
  bar: css({ height: '100%', background: theme.colors.primary.main, transition: 'width 0.2s ease' }),
});
