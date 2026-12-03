import { ListFilterInit } from '../../utils/filters';

/** What a bulk action applies to: explicit ids, or every collector matching the filter except some. */
export type BulkTarget =
  | { kind: 'ids'; ids: string[] }
  | { kind: 'filter'; filter: ListFilterInit; excludeIds: string[]; expectedCount?: number };

export function bulkTargetCount(target: BulkTarget): number | undefined {
  return target.kind === 'ids' ? target.ids.length : target.expectedCount;
}
