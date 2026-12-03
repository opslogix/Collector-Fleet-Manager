import { css } from '@emotion/css';
import React, { useMemo } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Combobox, ComboboxOption, Stack, Tooltip, useStyles2 } from '@grafana/ui';

import { useCollectorAttributes } from '../../api/hooks';
import {
  emptyMatcherRow,
  MATCHER_OPERATORS,
  MatcherOperator,
  MatcherRow,
  MAX_MATCHERS,
  OPERATOR_LABELS,
  validateMatcherRow,
} from '../../utils/matchers';

const OPERATOR_OPTIONS: Array<ComboboxOption<MatcherOperator>> = MATCHER_OPERATORS.map((op) => ({
  label: op,
  value: op,
  description: OPERATOR_LABELS[op],
}));

interface Props {
  rows: MatcherRow[];
  onChange: (rows: MatcherRow[]) => void;
  disabled?: boolean;
  disabledReason?: string;
}

/** Editable list of `attribute operator value` matchers with suggestions from the fleet's attributes. */
export function MatcherEditor({ rows, onChange, disabled = false, disabledReason }: Props) {
  const styles = useStyles2(getStyles);
  const { data: attributes, isLoading } = useCollectorAttributes();

  const nameOptions = useMemo<Array<ComboboxOption<string>>>(() => {
    const remote = Object.keys(attributes?.remoteAttributes ?? {}).sort();
    const local = Object.keys(attributes?.localAttributes ?? {}).sort();
    const reserved = local.filter((k) => k.startsWith('collector.'));
    const plainLocal = local.filter((k) => !k.startsWith('collector.'));
    const seen = new Set<string>();
    const out: Array<ComboboxOption<string>> = [];
    const push = (keys: string[], group: string) => {
      for (const k of keys) {
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ label: k, value: k, group });
        }
      }
    };
    push(['collector.ID', ...reserved], 'Built-in (collector.*)');
    push(remote, 'Set in Fleet Management');
    push(plainLocal, 'Reported by collectors');
    return out;
  }, [attributes]);

  const valuesFor = (name: string): Array<ComboboxOption<string>> => {
    const values = new Set<string>();
    for (const source of [attributes?.remoteAttributes, attributes?.localAttributes]) {
      for (const v of source?.[name]?.values ?? []) {
        values.add(v.value);
      }
    }
    return Array.from(values)
      .sort()
      .map((v) => ({ label: v, value: v }));
  };

  const update = (index: number, patch: Partial<MatcherRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const addButton = (
    <Button
      icon="plus"
      variant="secondary"
      disabled={disabled || rows.length >= MAX_MATCHERS}
      onClick={() => onChange([...rows, emptyMatcherRow()])}
      aria-label="Add matching attribute"
    >
      {rows.length === 0 ? 'Add attribute' : ''}
    </Button>
  );

  return (
    <Stack direction="column" gap={1}>
      {rows.map((row, index) => {
        const error = validateMatcherRow(row);
        const withCurrent = (options: Array<ComboboxOption<string>>, value: string) =>
          value && !options.some((o) => o.value === value) ? [{ label: value, value }, ...options] : options;
        return (
          <div key={row.id} className={styles.row}>
            <div className={styles.name}>
              <Combobox<string>
                aria-label="Attribute name"
                placeholder="Attribute"
                options={withCurrent(nameOptions, row.name)}
                value={row.name || null}
                createCustomValue
                loading={isLoading}
                disabled={disabled}
                invalid={!!error && error !== 'This regular expression does not compile'}
                onChange={(option) => update(index, { name: option?.value ?? '', value: '' })}
              />
            </div>
            <div className={styles.operator}>
              <Combobox<MatcherOperator>
                aria-label="Operator"
                options={OPERATOR_OPTIONS}
                value={row.operator}
                disabled={disabled}
                onChange={(option) => option && update(index, { operator: option.value })}
              />
            </div>
            <div className={styles.value}>
              <Combobox<string>
                aria-label="Attribute value"
                placeholder="Value"
                options={withCurrent(valuesFor(row.name), row.value)}
                value={row.value || null}
                createCustomValue
                disabled={disabled || !row.name}
                invalid={error === 'This regular expression does not compile'}
                onChange={(option) => update(index, { value: option?.value ?? '' })}
              />
            </div>
            <Button
              variant="secondary"
              icon="times"
              aria-label="Remove attribute"
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            />
            {error && <span className={styles.error}>{error}</span>}
          </div>
        );
      })}
      <div>
        {disabledReason ? (
          <Tooltip content={disabledReason}>
            <span>{addButton}</span>
          </Tooltip>
        ) : (
          addButton
        )}
        {rows.length >= MAX_MATCHERS && (
          <span className={styles.limit}>A pipeline can have at most {MAX_MATCHERS} matching attributes.</span>
        )}
      </div>
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  row: css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  }),
  name: css({
    width: 280,
  }),
  operator: css({
    width: 96,
  }),
  value: css({
    width: 280,
  }),
  error: css({
    color: theme.colors.error.text,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  limit: css({
    marginLeft: theme.spacing(1),
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
