import { ComboboxOption } from '@grafana/ui';

import { ListCollectorAttributesResponse } from '../../../../gen/collector/v2/collector_pb';
import { RESERVED_ATTRIBUTE_PREFIX } from '../../constants';

type AttributesData = Pick<ListCollectorAttributesResponse, 'localAttributes' | 'remoteAttributes'> | undefined;

/**
 * Attribute name options grouped like the cloud filter: reserved `collector.*` attributes first,
 * then remote, then local attributes.
 */
export function attributeNameOptions(
  data: AttributesData,
  { includeReserved = true, exclude = [] as string[] } = {}
): Array<ComboboxOption<string>> {
  const local = Object.keys(data?.localAttributes ?? {}).sort();
  const remote = Object.keys(data?.remoteAttributes ?? {}).sort();
  const excluded = new Set(exclude);
  const seen = new Set<string>();
  const out: Array<ComboboxOption<string>> = [];
  const push = (option: ComboboxOption<string>) => {
    if (!seen.has(option.value) && !excluded.has(option.value)) {
      seen.add(option.value);
      out.push(option);
    }
  };

  if (includeReserved) {
    local
      .filter((n) => n.startsWith(RESERVED_ATTRIBUTE_PREFIX))
      .forEach((n) =>
        push({ label: n.slice(RESERVED_ATTRIBUTE_PREFIX.length), value: n, group: 'Reserved attributes' })
      );
  }
  remote
    .filter((n) => !n.startsWith(RESERVED_ATTRIBUTE_PREFIX))
    .forEach((n) => push({ label: n, value: n, group: 'Remote attributes' }));
  local
    .filter((n) => !n.startsWith(RESERVED_ATTRIBUTE_PREFIX))
    .forEach((n) => push({ label: n, value: n, group: 'Local attributes' }));
  return out;
}

/** Known values of an attribute (local and remote merged). */
export function attributeValueOptions(data: AttributesData, name: string): Array<ComboboxOption<string>> {
  const values = new Set<string>();
  for (const source of [data?.localAttributes, data?.remoteAttributes]) {
    source?.[name]?.values.forEach((v) => values.add(v.value));
  }
  return [...values].sort().map((v) => ({ label: v, value: v }));
}

/** Makes sure the current value is offered even when it is not a known one. */
export function withCurrent(options: Array<ComboboxOption<string>>, value: string): Array<ComboboxOption<string>> {
  if (!value || options.some((o) => o.value === value)) {
    return options;
  }
  return [{ label: value, value }, ...options];
}
