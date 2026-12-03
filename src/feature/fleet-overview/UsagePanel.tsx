import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { SceneComponentProps, SceneObjectBase, SceneObjectState } from '@grafana/scenes';
import { Icon, Tooltip, useStyles2, useTheme2 } from '@grafana/ui';

export interface UsageRowData {
  label: string;
  value: string;
  description?: string;
  percentage: number;
  color: 'success' | 'warning' | 'error' | 'info';
  tooltip?: string;
}

interface UsagePanelState extends SceneObjectState {
  title: string;
  rows: UsageRowData[];
}

function UsagePanelRenderer({ model }: SceneComponentProps<UsagePanel>) {
  const { title, rows } = model.useState();
  const styles = useStyles2(getStyles);
  const theme = useTheme2();
  return (
    <div className={styles.card} role="region" aria-label={title}>
      <div className={styles.title}>{title}</div>
      <div className={styles.rows} role="list">
        {rows.map((row) => (
          <div key={row.label} className={styles.row} role="listitem">
            <div className={styles.header}>
              <span className={styles.label}>
                {row.label}
                {row.tooltip && (
                  <Tooltip content={row.tooltip}>
                    <Icon name="info-circle" size="sm" className={styles.info} />
                  </Tooltip>
                )}
              </span>
              <span className={styles.value} style={{ color: theme.colors[row.color].text }}>
                {row.value}
              </span>
            </div>
            {row.description && <div className={styles.description}>{row.description}</div>}
            <div className={styles.track}>
              <div
                className={styles.bar}
                style={{ width: `${Math.min(row.percentage, 100)}%`, background: theme.colors[row.color].main }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A card of labelled progress bars (resource limits, pipeline errors). */
export class UsagePanel extends SceneObjectBase<UsagePanelState> {
  static Component = UsagePanelRenderer;
}

const getStyles = (theme: GrafanaTheme2) => ({
  card: css({
    width: '100%',
    height: '100%',
    padding: theme.spacing(2),
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
  }),
  title: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
    marginBottom: theme.spacing(2),
  }),
  rows: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(2.5) }),
  row: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.5) }),
  header: css({ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }),
  label: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontSize: theme.typography.bodySmall.fontSize,
    fontWeight: theme.typography.fontWeightMedium,
  }),
  info: css({ color: theme.colors.text.secondary, cursor: 'help' }),
  value: css({ fontSize: theme.typography.h4.fontSize, fontWeight: theme.typography.fontWeightBold }),
  description: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  track: css({
    height: 6,
    marginTop: theme.spacing(0.5),
    overflow: 'hidden',
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.pill,
  }),
  bar: css({ height: '100%', borderRadius: theme.shape.radius.pill, transition: 'width 0.3s ease' }),
});

export function usageColor(pct: number): UsageRowData['color'] {
  if (pct >= 90) {
    return 'error';
  }
  if (pct >= 75) {
    return 'warning';
  }
  return 'success';
}
