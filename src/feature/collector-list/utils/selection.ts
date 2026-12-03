import { CollectorSelection } from '../types';

export const EMPTY_SELECTION: CollectorSelection = { allMatching: false, ids: new Set(), excludedIds: new Set() };

export function isSelected(selection: CollectorSelection, id: string): boolean {
  return selection.allMatching ? !selection.excludedIds.has(id) : selection.ids.has(id);
}

export function toggleSelected(selection: CollectorSelection, id: string): CollectorSelection {
  if (selection.allMatching) {
    const excludedIds = new Set(selection.excludedIds);
    if (excludedIds.has(id)) {
      excludedIds.delete(id);
    } else {
      excludedIds.add(id);
    }
    return { ...selection, excludedIds };
  }
  const ids = new Set(selection.ids);
  if (ids.has(id)) {
    ids.delete(id);
  } else {
    ids.add(id);
  }
  return { ...selection, ids };
}

export function selectIds(ids: string[]): CollectorSelection {
  return { allMatching: false, ids: new Set(ids), excludedIds: new Set() };
}

export function selectAllMatching(): CollectorSelection {
  return { allMatching: true, ids: new Set(), excludedIds: new Set() };
}

/** Number of selected collectors; in "all matching" mode it needs the server's filtered total. */
export function selectedCount(selection: CollectorSelection, matchingTotal: number | undefined): number {
  if (selection.allMatching) {
    return Math.max(0, (matchingTotal ?? 0) - selection.excludedIds.size);
  }
  return selection.ids.size;
}

/** Selected ids among the loaded rows (explicit ids in normal mode). */
export function selectedLoadedIds(selection: CollectorSelection, loadedIds: string[]): string[] {
  return loadedIds.filter((id) => isSelected(selection, id));
}

export type HeaderCheckboxState = 'none' | 'some' | 'all';

export function headerCheckboxState(selection: CollectorSelection, loadedIds: string[]): HeaderCheckboxState {
  if (loadedIds.length === 0) {
    return 'none';
  }
  const count = selectedLoadedIds(selection, loadedIds).length;
  if (count === 0) {
    return 'none';
  }
  return count === loadedIds.length ? 'all' : 'some';
}

/** Drops ids that are no longer listed (e.g. after a filter change). Leaves "all matching" mode untouched. */
export function pruneSelection(selection: CollectorSelection, loadedIds: string[]): CollectorSelection {
  if (selection.allMatching) {
    return selection;
  }
  const loaded = new Set(loadedIds);
  const ids = new Set([...selection.ids].filter((id) => loaded.has(id)));
  return ids.size === selection.ids.size ? selection : { ...selection, ids };
}
