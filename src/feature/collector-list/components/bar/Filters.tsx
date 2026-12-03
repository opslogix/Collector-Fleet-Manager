import { css } from '@emotion/css';
import React from 'react';

import { Combobox, ComboboxOption, MultiCombobox, Stack } from '@grafana/ui';

import { CollectorTypeFilter, StatusFilterValue } from '../../types';

const STATUS_OPTIONS: Array<ComboboxOption<StatusFilterValue>> = [
  { label: 'Healthy', value: StatusFilterValue.Healthy },
  { label: 'Warning', value: StatusFilterValue.Warning },
  { label: 'Error', value: StatusFilterValue.Error },
  { label: 'Active', value: StatusFilterValue.Active },
  { label: 'Inactive', value: StatusFilterValue.Inactive },
];

export function StatusFilter({
  value,
  onChange,
}: {
  value: StatusFilterValue[];
  onChange: (value: StatusFilterValue[]) => void;
}) {
  return (
    <Stack direction="row" alignItems="center">
      <label className={styles.label} htmlFor="collector-status-filter">
        Status
      </label>
      <MultiCombobox<StatusFilterValue>
        id="collector-status-filter"
        options={STATUS_OPTIONS}
        value={value}
        width="auto"
        minWidth={20}
        placeholder="All collectors"
        onChange={(options) => onChange(options.map((o) => o.value))}
      />
    </Stack>
  );
}

const TYPE_OPTIONS: Array<ComboboxOption<string>> = [
  { label: 'All', value: 'all' },
  { label: 'Alloy', value: 'alloy' },
  { label: 'OTel', value: 'otel' },
];

export function CollectorTypeSelect({
  value,
  onChange,
}: {
  value: CollectorTypeFilter;
  onChange: (value: CollectorTypeFilter) => void;
}) {
  return (
    <Stack direction="row" alignItems="center">
      <label className={styles.label} htmlFor="collector-type-filter">
        Collector type
      </label>
      <Combobox<string>
        id="collector-type-filter"
        options={TYPE_OPTIONS}
        value={value ?? 'all'}
        width="auto"
        minWidth={10}
        onChange={(option) => onChange(option.value === 'alloy' || option.value === 'otel' ? option.value : null)}
      />
    </Stack>
  );
}

const styles = {
  label: css({ alignContent: 'center', whiteSpace: 'nowrap' }),
};
