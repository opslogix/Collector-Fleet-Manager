import { Operation_OpType } from '../../../gen/collector/v2/collector_pb';
import { buildBulkOperations, chunk, pairsToAttributes, replaceOperations } from './bulkOps';
import { getActiveCollectorCountText } from './countText';
import {
  EMPTY_SELECTION,
  headerCheckboxState,
  isSelected,
  pruneSelection,
  selectAllMatching,
  selectedCount,
  selectIds,
  toggleSelected,
} from './selection';

const pair = (name: string, value = '') => ({ id: name || 'empty', name, value });

describe('buildBulkOperations', () => {
  it('builds add, remove and replace operations in order, skipping empty rows', () => {
    const ops = buildBulkOperations({
      add: [pair('env', 'prod'), pair('')],
      remove: [pair('old')],
      replace: [{ current: pair('team', 'a'), next: pair('team', 'b') }],
    });
    expect(ops).toEqual([
      { op: Operation_OpType.ADD, path: 'remoteAttributes.env', value: 'prod' },
      { op: Operation_OpType.REMOVE, path: 'remoteAttributes.old' },
      { op: Operation_OpType.REPLACE, path: 'remoteAttributes.team', value: 'b', oldValue: 'a' },
    ]);
  });

  it('renames with MOVE and only replaces the value when it changes', () => {
    expect(replaceOperations({ current: pair('team', 'a'), next: pair('owner', 'a') })).toEqual([
      { op: Operation_OpType.MOVE, from: 'remoteAttributes.team', path: 'remoteAttributes.owner' },
    ]);
    expect(replaceOperations({ current: pair('team'), next: pair('owner', 'x') })).toEqual([
      { op: Operation_OpType.MOVE, from: 'remoteAttributes.team', path: 'remoteAttributes.owner' },
      { op: Operation_OpType.REPLACE, path: 'remoteAttributes.owner', value: 'x' },
    ]);
  });

  it('chunks ids and converts pairs to attributes', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(pairsToAttributes([pair('a', '1'), pair(''), pair(' b ', '2')])).toEqual({ a: '1', b: '2' });
  });
});

describe('selection', () => {
  it('toggles explicit ids', () => {
    let s = toggleSelected(EMPTY_SELECTION, 'a');
    expect(isSelected(s, 'a')).toBe(true);
    s = toggleSelected(s, 'a');
    expect(isSelected(s, 'a')).toBe(false);
  });

  it('tracks exclusions in "all matching" mode and counts against the server total', () => {
    let s = selectAllMatching();
    expect(isSelected(s, 'anything')).toBe(true);
    s = toggleSelected(s, 'b');
    expect(isSelected(s, 'b')).toBe(false);
    expect(selectedCount(s, 10)).toBe(9);
    expect(selectedCount(selectIds(['a', 'b']), 10)).toBe(2);
  });

  it('computes the header checkbox state over loaded rows', () => {
    expect(headerCheckboxState(EMPTY_SELECTION, ['a', 'b'])).toBe('none');
    expect(headerCheckboxState(selectIds(['a']), ['a', 'b'])).toBe('some');
    expect(headerCheckboxState(selectIds(['a', 'b']), ['a', 'b'])).toBe('all');
  });

  it('prunes ids that are no longer listed', () => {
    expect([...pruneSelection(selectIds(['a', 'c']), ['a', 'b']).ids]).toEqual(['a']);
  });
});

describe('getActiveCollectorCountText', () => {
  it('describes loaded, selected and total counts', () => {
    expect(getActiveCollectorCountText({ selectedCount: 0, loadedCount: 5, hasNextPage: false })).toBe('5 of 5');
    expect(
      getActiveCollectorCountText({ selectedCount: 2, loadedCount: 100, hasNextPage: true, totalCount: 812 })
    ).toBe('2 selected of 812');
    expect(getActiveCollectorCountText({ selectedCount: 0, loadedCount: 100, hasNextPage: true })).toBe('100 of many');
    expect(
      getActiveCollectorCountText({ selectedCount: 0, loadedCount: 100, hasNextPage: true, isTotalLoading: true })
    ).toBe('100 of …');
  });
});
