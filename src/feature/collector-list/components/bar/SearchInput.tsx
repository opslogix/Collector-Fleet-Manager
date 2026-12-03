import { css } from '@emotion/css';
import React, { useEffect, useRef, useState } from 'react';

import { Icon, IconButton, Input } from '@grafana/ui';

import { SEARCH_DEBOUNCE_MS } from '../../constants';

interface Props {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

/** Debounced search box; the committed value lives in the URL (`?search=`). */
export function SearchInput({ value, onChange, placeholder = 'Filter by collector ID' }: Props) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastCommitted = useRef(value);

  useEffect(() => {
    // Follow external changes (Clear filters, back navigation) without clobbering typing.
    if (value !== lastCommitted.current) {
      lastCommitted.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const commit = (next: string) => {
    lastCommitted.current = next;
    onChange(next);
  };

  return (
    <div className={styles.search}>
      <Input
        value={text}
        aria-label="Search collectors"
        placeholder={placeholder}
        prefix={<Icon name="search" />}
        suffix={
          text ? (
            <IconButton
              name="times"
              size="sm"
              aria-label="Clear search"
              onClick={() => {
                clearTimeout(timer.current);
                setText('');
                commit('');
              }}
            />
          ) : undefined
        }
        onChange={(e) => {
          const next = e.currentTarget.value;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => commit(next), SEARCH_DEBOUNCE_MS);
        }}
      />
    </div>
  );
}

const styles = {
  search: css({ display: 'flex', flexGrow: 1, alignItems: 'center' }),
};
