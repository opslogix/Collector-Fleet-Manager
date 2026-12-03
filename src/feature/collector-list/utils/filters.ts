import { CollectorType, ListCollectorsRequest_SortBy } from '../../../gen/collector/v2/collector_pb';
import { ATTRIBUTE_MAX_LENGTH, ATTRIBUTE_NAME_REGEX, RESERVED_ATTRIBUTE_PREFIX } from '../constants';
import {
  AttributeFilter,
  AttributeOperator,
  CollectorTypeFilter,
  ColumnId,
  InventoryFilters,
  SortState,
  StatusFilterValue,
} from '../types';

const OPERATORS: AttributeOperator[] = [
  AttributeOperator.Matches,
  AttributeOperator.NotMatches,
  AttributeOperator.NotEquals,
  AttributeOperator.Equals,
];

let idCounter = 0;
/** Locally unique id for list rows (React keys). */
export function newRowId(): string {
  idCounter += 1;
  return `row-${Date.now().toString(36)}-${idCounter}`;
}

/** Quotes a matcher value the way the server's parser (Go strconv.Unquote) expects. */
export function quoteMatcherValue(value: string): string {
  return JSON.stringify(value);
}

/** Wire form of a filter row: `name<op>"value"`. */
export function filterToMatcher(filter: Pick<AttributeFilter, 'name' | 'operator' | 'value'>): string {
  return `${filter.name}${filter.operator}${quoteMatcherValue(filter.value ?? '')}`;
}

/** Wire matchers for every filter row that has an attribute name. */
export function attributeFiltersToMatchers(filters: AttributeFilter[]): string[] {
  return filters.filter((f) => f.name.trim() !== '').map(filterToMatcher);
}

/**
 * Parses `name<op>value` (value optionally double-quoted). Returns undefined for
 * input without an attribute name or operator.
 */
export function parseMatcher(raw: string): Omit<AttributeFilter, 'id'> | undefined {
  const text = raw.trim();
  for (let i = 0; i < text.length; i++) {
    const op = OPERATORS.find((candidate) => text.startsWith(candidate, i));
    if (!op) {
      continue;
    }
    const name = text.slice(0, i).trim();
    if (!name) {
      return undefined;
    }
    let value = text.slice(i + op.length).trim();
    if (value.startsWith('"')) {
      try {
        value = JSON.parse(value);
      } catch {
        value = value.replace(/^"|"$/g, '');
      }
    }
    return { name, operator: op, value };
  }
  return undefined;
}

/** URL form of a filter row (unquoted, readable): `name<op>value`. */
export function filterToUrlValue(filter: AttributeFilter): string {
  return `${filter.name}${filter.operator}${filter.value}`;
}

export function urlValuesToFilters(values: string[]): AttributeFilter[] {
  return values.flatMap((v) => {
    const parsed = parseMatcher(v);
    return parsed ? [{ ...parsed, id: newRowId() }] : [];
  });
}

const STATUS_ALIASES: Record<string, StatusFilterValue> = {
  healthy: StatusFilterValue.Healthy,
  warning: StatusFilterValue.Warning,
  error: StatusFilterValue.Error,
  active: StatusFilterValue.Active,
  inactive: StatusFilterValue.Inactive,
  offline: StatusFilterValue.Inactive,
};

/** Parses `?status=` values; accepts repeated params and comma-separated lists. */
export function parseStatusParams(values: string[]): StatusFilterValue[] {
  const out: StatusFilterValue[] = [];
  for (const raw of values) {
    for (const part of raw.split(',')) {
      const status = STATUS_ALIASES[part.trim().toLowerCase()];
      if (status && !out.includes(status)) {
        out.push(status);
      }
    }
  }
  return out;
}

export function parseCollectorTypeParam(value: string | null): CollectorTypeFilter {
  if (value === 'alloy' || value === 'otel') {
    return value;
  }
  return null;
}

export function collectorTypeToProto(type: CollectorTypeFilter): CollectorType | undefined {
  if (type === 'alloy') {
    return CollectorType.ALLOY;
  }
  if (type === 'otel') {
    return CollectorType.OTEL;
  }
  return undefined;
}

/** The `filter` object for ListCollectors, CountCollectors and filter-based selections. */
export interface ListFilterInit {
  matchers: string[];
  statuses: string[];
  activityStates: string[];
  id?: string;
  collectorType?: CollectorType;
}

export function buildListFilter(filters: InventoryFilters): ListFilterInit {
  const healthStatuses = [StatusFilterValue.Healthy, StatusFilterValue.Warning, StatusFilterValue.Error];
  const activity = [StatusFilterValue.Active, StatusFilterValue.Inactive];
  const search = filters.search.trim();
  const result: ListFilterInit = {
    matchers: attributeFiltersToMatchers(filters.attributes),
    statuses: filters.statuses.filter((s) => healthStatuses.includes(s)),
    activityStates: filters.statuses.filter((s) => activity.includes(s)),
  };
  if (search) {
    result.id = search;
  }
  const collectorType = collectorTypeToProto(filters.collectorType);
  if (collectorType !== undefined) {
    result.collectorType = collectorType;
  }
  return result;
}

export function hasNonSearchFilters(filters: InventoryFilters): boolean {
  return (
    filters.statuses.length > 0 ||
    filters.collectorType !== null ||
    filters.attributes.some((f) => f.name.trim() !== '')
  );
}

export function hasAnyFilter(filters: InventoryFilters): boolean {
  return filters.search.trim() !== '' || hasNonSearchFilters(filters);
}

export const DEFAULT_SORT: SortState = { id: ColumnId.LastModified, desc: true };

export function sortToRequest(sort: SortState): { sortBy: ListCollectorsRequest_SortBy; sortDescending: boolean } {
  return {
    sortBy: sort.id === ColumnId.ID ? ListCollectorsRequest_SortBy.ID : ListCollectorsRequest_SortBy.LAST_MODIFIED,
    sortDescending: sort.desc,
  };
}

/** Validation message for a remote attribute name, or undefined when valid. */
export function validateAttributeName(name: string): string | undefined {
  if (!name) {
    return 'Enter a name for the attribute.';
  }
  if (name.startsWith(RESERVED_ATTRIBUTE_PREFIX)) {
    return `"${name}" is reserved for collector-reported values and can’t be set remotely.`;
  }
  if (name.length > ATTRIBUTE_MAX_LENGTH) {
    return `Names are limited to ${ATTRIBUTE_MAX_LENGTH} characters.`;
  }
  if (!ATTRIBUTE_NAME_REGEX.test(name)) {
    return 'Use a letter or _ as the first character, followed by letters, digits or any of _ . - /.';
  }
  return undefined;
}

export function validateAttributeValue(value: string): string | undefined {
  if (value.length > ATTRIBUTE_MAX_LENGTH) {
    return `Values are limited to ${ATTRIBUTE_MAX_LENGTH} characters.`;
  }
  return undefined;
}
