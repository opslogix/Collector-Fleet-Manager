import { css, cx } from '@emotion/css';
import React, { useMemo, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, useStyles2 } from '@grafana/ui';

import { collapseUnchanged, diffLines, diffStats, SplitCell, SplitRow, toSplitRows } from '../../utils/lineDiff';

interface Props {
  oldText: string;
  newText: string;
  oldTitle: string;
  newTitle: string;
}

/** Side-by-side line diff with collapsed unchanged sections. */
export function DiffView({ oldText, newText, oldTitle, newTitle }: Props) {
  const styles = useStyles2(getStyles);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const { rows, stats } = useMemo(() => {
    const lines = diffLines(oldText, newText);
    return { rows: toSplitRows(lines), stats: diffStats(lines) };
  }, [oldText, newText]);
  const segments = useMemo(
    () => collapseUnchanged(rows, (r: SplitRow) => r.left?.type !== 'equal' || r.right?.type !== 'equal', 3),
    [rows]
  );

  const cell = (c: SplitCell | undefined, side: 'left' | 'right') => (
    <>
      <td className={styles.lineNo}>{c?.line ?? ''}</td>
      <td
        className={cx(
          styles.code,
          c?.type === 'remove' && styles.removed,
          c?.type === 'add' && styles.added,
          !c && styles.empty
        )}
      >
        {c ? (
          <>
            <span className={styles.marker}>{c.type === 'remove' ? '-' : c.type === 'add' ? '+' : ' '}</span>
            {c.text}
          </>
        ) : null}
      </td>
      {side === 'left' && <td className={styles.gutter} />}
    </>
  );

  return (
    <div className={styles.wrapper}>
      <div className={styles.summary}>
        {stats.added === 0 && stats.removed === 0 ? (
          <span>No differences: both revisions contain the same configuration.</span>
        ) : (
          <>
            <span className={styles.addedText}>+{stats.added}</span>
            <span className={styles.removedText}>−{stats.removed}</span>
            <span>lines changed</span>
          </>
        )}
      </div>
      <div className={styles.scroll}>
        <table className={styles.table} aria-label="Line-by-line comparison">
          <thead>
            <tr>
              <th colSpan={2}>{oldTitle}</th>
              <th className={styles.gutter} />
              <th colSpan={2}>{newTitle}</th>
            </tr>
          </thead>
          <tbody>
            {segments.map((segment) => {
              if (segment.kind === 'gap' && !expanded.has(segment.startIndex)) {
                return (
                  <tr key={`gap-${segment.startIndex}`}>
                    <td colSpan={5} className={styles.gap}>
                      <Button
                        size="sm"
                        fill="text"
                        icon="angle-down"
                        onClick={() => setExpanded((prev) => new Set(prev).add(segment.startIndex))}
                      >
                        Show {segment.count} unchanged {segment.count === 1 ? 'line' : 'lines'}
                      </Button>
                    </td>
                  </tr>
                );
              }
              const segRows =
                segment.kind === 'rows'
                  ? segment.rows
                  : rows.slice(segment.startIndex, segment.startIndex + segment.count);
              return segRows.map((row, i) => (
                <tr key={segment.startIndex + i}>
                  {cell(row.left, 'left')}
                  {cell(row.right, 'right')}
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => {
  const addBg = theme.isDark ? 'rgba(115, 191, 105, 0.18)' : 'rgba(26, 127, 55, 0.12)';
  const removeBg = theme.isDark ? 'rgba(242, 73, 92, 0.18)' : 'rgba(207, 34, 46, 0.12)';
  return {
    wrapper: css({
      display: 'flex',
      flexDirection: 'column',
      gap: theme.spacing(1),
    }),
    summary: css({
      display: 'flex',
      gap: theme.spacing(1),
      color: theme.colors.text.secondary,
      fontSize: theme.typography.bodySmall.fontSize,
    }),
    addedText: css({ color: theme.colors.success.text, fontWeight: theme.typography.fontWeightMedium }),
    removedText: css({ color: theme.colors.error.text, fontWeight: theme.typography.fontWeightMedium }),
    scroll: css({
      maxHeight: 'calc(100vh - 380px)',
      minHeight: 300,
      overflow: 'auto',
      border: `1px solid ${theme.colors.border.weak}`,
      borderRadius: theme.shape.radius.default,
      background: theme.components.input.background,
    }),
    table: css({
      width: '100%',
      borderCollapse: 'collapse',
      tableLayout: 'fixed',
      fontFamily: theme.typography.fontFamilyMonospace,
      fontSize: theme.typography.bodySmall.fontSize,
      th: {
        position: 'sticky',
        top: 0,
        zIndex: 1,
        textAlign: 'left',
        padding: theme.spacing(0.75, 1),
        background: theme.colors.background.secondary,
        fontFamily: theme.typography.fontFamily,
        fontWeight: theme.typography.fontWeightMedium,
        borderBottom: `1px solid ${theme.colors.border.weak}`,
      },
    }),
    lineNo: css({
      width: 48,
      padding: theme.spacing(0, 1),
      textAlign: 'right',
      color: theme.colors.text.disabled,
      userSelect: 'none',
      verticalAlign: 'top',
    }),
    code: css({
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-all',
      padding: theme.spacing(0, 1),
      verticalAlign: 'top',
    }),
    marker: css({
      display: 'inline-block',
      width: '1.5ch',
      color: theme.colors.text.secondary,
      userSelect: 'none',
    }),
    added: css({ background: addBg }),
    removed: css({ background: removeBg }),
    empty: css({ background: theme.colors.background.secondary }),
    gutter: css({
      width: 8,
      background: theme.colors.background.secondary,
    }),
    gap: css({
      textAlign: 'center',
      background: theme.colors.background.secondary,
      borderTop: `1px solid ${theme.colors.border.weak}`,
      borderBottom: `1px solid ${theme.colors.border.weak}`,
    }),
  };
};
