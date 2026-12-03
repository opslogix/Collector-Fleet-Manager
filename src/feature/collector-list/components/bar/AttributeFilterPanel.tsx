import { css } from '@emotion/css';
import React from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Combobox, ComboboxOption, Input, Stack, useStyles2 } from '@grafana/ui';

import { useCollectorAttributes } from '../../hooks/useCollectorList';
import { AttributeFilter, AttributeOperator } from '../../types';
import { newRowId } from '../../utils/filters';
import { attributeNameOptions, attributeValueOptions, withCurrent } from '../attributes/attributeOptions';

const OPERATOR_OPTIONS: Array<ComboboxOption<AttributeOperator>> = [
  { label: '=', value: AttributeOperator.Equals },
  { label: '!=', value: AttributeOperator.NotEquals },
  { label: '=~', value: AttributeOperator.Matches },
  { label: '!~', value: AttributeOperator.NotMatches },
];

interface Props {
  rows: AttributeFilter[];
  onChange: (rows: AttributeFilter[]) => void;
}

/** Attribute matcher filter: `name <op> value` rows plus a "Filter" button that adds one. */
export function AttributeFilterPanel({ rows, onChange }: Props) {
  const styles = useStyles2(getStyles);
  const { data, isLoading } = useCollectorAttributes();
  const nameOptions = attributeNameOptions(data);

  const update = (index: number, patch: Partial<AttributeFilter>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <Stack direction="row" wrap="wrap" alignItems="center">
      {rows.map((row, index) => {
        const isRegex = row.operator === AttributeOperator.Matches || row.operator === AttributeOperator.NotMatches;
        return (
          <div key={row.id} className={styles.item} data-testid="attribute-filter">
            <Combobox<string>
              aria-label="Attribute name"
              placeholder="Attribute"
              options={withCurrent(nameOptions, row.name)}
              value={row.name || null}
              loading={isLoading}
              createCustomValue
              width="auto"
              minWidth={16}
              onChange={(option) => update(index, { name: option.value, value: '' })}
            />
            <Combobox<AttributeOperator>
              aria-label="Operator"
              options={OPERATOR_OPTIONS}
              value={row.operator}
              width={8}
              onChange={(option) => update(index, { operator: option.value })}
            />
            {isRegex ? (
              <Input
                aria-label="Attribute value"
                placeholder="Regular expression"
                width={24}
                defaultValue={row.value}
                onBlur={(e) => update(index, { value: e.currentTarget.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    update(index, { value: e.currentTarget.value });
                  }
                }}
              />
            ) : (
              <Combobox<string>
                aria-label="Attribute value"
                placeholder="Value"
                options={withCurrent(attributeValueOptions(data, row.name), row.value)}
                value={row.value || null}
                createCustomValue
                width="auto"
                minWidth={16}
                onChange={(option) => update(index, { value: option.value })}
              />
            )}
            <Button
              variant="secondary"
              icon="times"
              aria-label="Remove attribute"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            />
          </div>
        );
      })}
      <Button
        icon="plus"
        variant="secondary"
        data-testid="inventory-filter-button"
        onClick={() => onChange([...rows, { id: newRowId(), name: '', operator: AttributeOperator.Equals, value: '' }])}
      >
        {rows.length === 0 ? 'Filter' : ''}
      </Button>
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  item: css({
    display: 'inline-flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
});
