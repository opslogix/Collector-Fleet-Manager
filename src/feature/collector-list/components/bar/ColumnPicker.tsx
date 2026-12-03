import { css } from '@emotion/css';
import React, { useCallback, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, Stack, Toggletip, useStyles2 } from '@grafana/ui';

import { COLUMNS_STORAGE_KEY } from '../../constants';
import { ColumnId } from '../../types';
import { HIDEABLE_COLUMNS } from '../table/columns';

function loadHidden(): ColumnId[] {
  try {
    const raw = localStorage.getItem(COLUMNS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id) => HIDEABLE_COLUMNS.some((c) => c.id === id)) : [];
  } catch {
    return [];
  }
}

/** Hidden column ids, persisted per browser. */
export function useHiddenColumns(): [ColumnId[], (hidden: ColumnId[]) => void] {
  const [hidden, setHidden] = useState<ColumnId[]>(loadHidden);
  const update = useCallback((next: ColumnId[]) => {
    setHidden(next);
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable (private mode): keep the choice for this session only.
    }
  }, []);
  return [hidden, update];
}

export function ColumnPicker({ hidden, onChange }: { hidden: ColumnId[]; onChange: (hidden: ColumnId[]) => void }) {
  const styles = useStyles2(getStyles);
  const content = (
    <Stack direction="column" gap={1}>
      <div className={styles.title}>Visible columns</div>
      {HIDEABLE_COLUMNS.map((col) => (
        <Checkbox
          key={col.id}
          label={col.header}
          value={!hidden.includes(col.id)}
          onChange={() =>
            onChange(hidden.includes(col.id) ? hidden.filter((id) => id !== col.id) : [...hidden, col.id])
          }
        />
      ))}
    </Stack>
  );
  return (
    <Toggletip content={content} closeButton={false} placement="bottom-end">
      <Button variant="secondary" fill="outline">
        Edit table
      </Button>
    </Toggletip>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  title: css({ fontWeight: theme.typography.fontWeightMedium }),
});
