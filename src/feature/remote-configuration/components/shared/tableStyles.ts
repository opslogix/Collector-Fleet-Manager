import { css } from '@emotion/css';

import { GrafanaTheme2 } from '@grafana/data';

/** Styles shared by the plain HTML tables in this feature, matching Grafana's table look. */
export const getTableStyles = (theme: GrafanaTheme2) => ({
  scroll: css({
    width: '100%',
    overflow: 'auto',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
  }),
  table: css({
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    'th, td': {
      padding: theme.spacing(1, 1.5),
      textAlign: 'left',
      verticalAlign: 'middle',
      borderBottom: `1px solid ${theme.colors.border.weak}`,
    },
    th: {
      position: 'sticky',
      top: 0,
      zIndex: 1,
      background: theme.colors.background.secondary,
      fontWeight: theme.typography.fontWeightMedium,
      whiteSpace: 'nowrap',
    },
    'tbody tr:last-child td': {
      borderBottom: 'none',
    },
    'tbody tr:hover': {
      background: theme.colors.action.hover,
    },
  }),
  highlightedRow: css({
    background: theme.colors.action.selected,
  }),
  clickableRow: css({
    cursor: 'pointer',
  }),
  sortButton: css({
    all: 'unset',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
    fontWeight: theme.typography.fontWeightMedium,
    '&:focus-visible': {
      outline: `2px solid ${theme.colors.primary.main}`,
    },
  }),
  sortIconInactive: css({
    color: theme.colors.text.disabled,
  }),
  footerRow: css({
    textAlign: 'center',
    color: theme.colors.text.secondary,
  }),
  sentinel: css({
    height: 1,
  }),
  muted: css({
    color: theme.colors.text.secondary,
  }),
});
