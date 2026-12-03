/** Values of the inventory Status filter (and of the `?status=` query param). */
export enum StatusFilterValue {
  Healthy = 'healthy',
  Warning = 'warning',
  Error = 'error',
  Active = 'active',
  Inactive = 'inactive',
}

export enum AttributeOperator {
  Equals = '=',
  NotEquals = '!=',
  Matches = '=~',
  NotMatches = '!~',
}

/** One row of the attribute matcher filter. */
export interface AttributeFilter {
  id: string;
  name: string;
  operator: AttributeOperator;
  value: string;
}

/** A remote attribute being edited (bulk edit modal, detail Attributes tab). */
export interface AttributePair {
  id: string;
  name: string;
  value: string;
}

export interface AttributeReplacePair {
  current: AttributePair;
  next: AttributePair;
}

export type CollectorTypeFilter = 'alloy' | 'otel' | null;

export enum ColumnId {
  Select = 'select',
  ID = 'id',
  Status = 'status',
  LastSeen = 'lastSeen',
  Version = 'version',
  OS = 'os',
  Attributes = 'attributes',
  LastModified = 'lastModified',
  Actions = 'actions',
}

/** Columns the server can sort by. */
export type SortableColumnId = ColumnId.ID | ColumnId.LastModified;

export interface SortState {
  id: SortableColumnId;
  desc: boolean;
}

export interface InventoryFilters {
  search: string;
  statuses: StatusFilterValue[];
  collectorType: CollectorTypeFilter;
  attributes: AttributeFilter[];
}

/** Selection is either an explicit set of ids, or "every collector matching the filters except these". */
export interface CollectorSelection {
  allMatching: boolean;
  ids: Set<string>;
  excludedIds: Set<string>;
}
