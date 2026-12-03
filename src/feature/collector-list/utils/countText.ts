const UNKNOWN_TOTAL_TEXT = 'many';
export const LOADING_TOTAL_TEXT = '…';

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

export function pluralizeWithCount(count: number, singular: string, plural?: string): string {
  return `${count} ${pluralize(count, singular, plural)}`;
}

interface ActiveCountOptions {
  selectedCount: number;
  loadedCount: number;
  hasNextPage: boolean;
  totalCount?: number;
  isTotalLoading?: boolean;
}

/** `"25 of 812"`, `"3 selected of 40"`; falls back to "many" while the filtered total is unknown. */
export function getActiveCollectorCountText({
  selectedCount,
  loadedCount,
  hasNextPage,
  totalCount,
  isTotalLoading = false,
}: ActiveCountOptions): string {
  let total: string;
  if (!hasNextPage) {
    total = `${loadedCount}`;
  } else if (totalCount !== undefined) {
    total = `${totalCount}`;
  } else {
    total = isTotalLoading ? LOADING_TOTAL_TEXT : UNKNOWN_TOTAL_TEXT;
  }
  const active = selectedCount > 0 ? `${selectedCount} selected` : `${loadedCount}`;
  return `${active} of ${total}`;
}

export function getTotalCollectorCountText(total: number): string {
  return pluralizeWithCount(total, 'collector');
}
