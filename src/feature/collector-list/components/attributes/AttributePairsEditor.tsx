import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Combobox, Stack, Tooltip, useStyles2 } from '@grafana/ui';

import { useCollectorAttributes } from '../../hooks/useCollectorList';
import { AttributePair } from '../../types';
import { newRowId, validateAttributeName, validateAttributeValue } from '../../utils/filters';
import { attributeNameOptions, attributeValueOptions, withCurrent } from './attributeOptions';

export const emptyPair = (): AttributePair => ({ id: newRowId(), name: '', value: '' });

interface NameSelectProps {
  value: string;
  onChange: (name: string) => void;
  /** Names already used elsewhere in the form. */
  taken: string[];
  disabled?: boolean;
  className?: string;
}

/** Remote attribute name picker: known names (non-reserved) or a new one, validated like the server. */
export function AttributeNameSelect({ value, onChange, taken, disabled, className }: NameSelectProps) {
  const styles = useStyles2(getStyles);
  const { data, isLoading } = useCollectorAttributes();
  const [message, setMessage] = useState<string>();
  const options = withCurrent(
    attributeNameOptions(data, { includeReserved: false, exclude: taken }).map(({ label, value: v }) => ({
      label,
      value: v,
    })),
    value
  );
  return (
    <div className={className}>
      <Combobox<string>
        aria-label="Attribute name"
        options={options}
        value={value || null}
        loading={isLoading}
        createCustomValue
        disabled={disabled}
        placeholder="Pick or enter a name"
        onBlur={() => setMessage(undefined)}
        onChange={(option) => {
          const next = option.value.trim();
          const error =
            validateAttributeName(next) ??
            (taken.includes(next) ? 'That name is already used in another row.' : undefined);
          setMessage(error);
          if (!error) {
            onChange(next);
          }
        }}
      />
      {message && (
        <div role="alert" className={styles.validation}>
          {message}
        </div>
      )}
    </div>
  );
}

interface ValueSelectProps {
  attributeName: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

export function AttributeValueSelect({ attributeName, value, onChange, disabled, className }: ValueSelectProps) {
  const styles = useStyles2(getStyles);
  const { data, isLoading } = useCollectorAttributes();
  const [message, setMessage] = useState<string>();
  return (
    <div className={className}>
      <Combobox<string>
        aria-label="Attribute value"
        options={withCurrent(attributeValueOptions(data, attributeName), value)}
        value={value || null}
        loading={isLoading}
        createCustomValue
        disabled={disabled}
        placeholder="Pick or enter a value"
        onBlur={() => setMessage(undefined)}
        onChange={(option) => {
          const error = validateAttributeValue(option.value);
          setMessage(error);
          if (!error) {
            onChange(option.value);
          }
        }}
      />
      {message && (
        <div role="alert" className={styles.validation}>
          {message}
        </div>
      )}
    </div>
  );
}

interface Props {
  pairs: AttributePair[];
  onChange: (pairs: AttributePair[]) => void;
  /** Names that cannot be picked (used by another section of the form). */
  excludedNames?: string[];
  /** Remove: only the name matters. */
  nameOnly?: boolean;
  disabled?: boolean;
}

/** Editable list of `name = value` remote attribute rows with add / remove buttons. */
export function AttributePairsEditor({ pairs, onChange, excludedNames = [], nameOnly = false, disabled }: Props) {
  const styles = useStyles2(getStyles);
  const update = (index: number, patch: Partial<AttributePair>) =>
    onChange(pairs.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const remove = (index: number) => onChange(pairs.length === 1 ? [emptyPair()] : pairs.filter((_, i) => i !== index));
  const addDisabled = pairs.some((p) => p.name === '' || (!nameOnly && p.value === ''));

  return (
    <div className={styles.wrapper}>
      <div className={styles.labels}>
        <span className={styles.label}>Attribute</span>
        {!nameOnly && <span className={styles.label}>Value</span>}
      </div>
      {pairs.map((pair, index) => {
        const taken = [...excludedNames, ...pairs.filter((_, i) => i !== index).map((p) => p.name)].filter(Boolean);
        return (
          <Stack key={pair.id} alignItems="flex-start" gap={0}>
            <AttributeNameSelect
              className={styles.field}
              value={pair.name}
              taken={taken}
              disabled={disabled}
              onChange={(name) => update(index, { name })}
            />
            {!nameOnly && (
              <>
                <Button className={styles.equals} variant="secondary" disabled>
                  =
                </Button>
                <AttributeValueSelect
                  className={styles.field}
                  attributeName={pair.name}
                  value={pair.value}
                  disabled={disabled}
                  onChange={(value) => update(index, { value })}
                />
              </>
            )}
            <Tooltip content="Remove attribute">
              <Button
                variant="secondary"
                icon="times"
                aria-label="Remove attribute"
                disabled={disabled}
                onClick={() => remove(index)}
              />
            </Tooltip>
          </Stack>
        );
      })}
      <div>
        <Button
          icon="plus"
          variant="secondary"
          aria-label="Add attribute"
          disabled={disabled || addDisabled}
          tooltip={addDisabled ? 'Fill in every row before adding another' : 'Add attribute'}
          onClick={() => onChange([...pairs, emptyPair()])}
        />
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), maxWidth: 700 }),
  labels: css({ display: 'flex', gap: theme.spacing(5) }),
  label: css({
    width: 'calc(50% - 32px)',
    minWidth: 250,
    fontWeight: theme.typography.fontWeightMedium,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  field: css({ minWidth: 250, width: 'calc(50% - 32px)' }),
  equals: css({ padding: '0 10px' }),
  validation: css({
    color: theme.colors.error.text,
    fontSize: theme.typography.bodySmall.fontSize,
    marginTop: theme.spacing(0.5),
  }),
});
