import { collapseUnchanged, diffLines, diffStats, toSplitRows } from '../lineDiff';

describe('diffLines', () => {
  it('returns only equal lines for identical input', () => {
    const d = diffLines('a\nb', 'a\nb');
    expect(d.every((l) => l.type === 'equal')).toBe(true);
    expect(diffStats(d)).toEqual({ added: 0, removed: 0 });
  });

  it('detects additions, removals and changes with line numbers', () => {
    const d = diffLines('a\nb\nc\nd', 'a\nx\nc\nd\ne');
    expect(d.map((l) => `${l.type[0]}${l.oldLine ?? '-'}:${l.newLine ?? '-'}:${l.text}`)).toEqual([
      'e1:1:a',
      'r2:-:b',
      'a-:2:x',
      'e3:3:c',
      'e4:4:d',
      'a-:5:e',
    ]);
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 });
  });

  it('handles empty sides', () => {
    expect(diffLines('', 'a\nb').map((l) => l.type)).toEqual(['add', 'add']);
    expect(diffLines('a', '').map((l) => l.type)).toEqual(['remove']);
  });

  it('pairs changes into split rows', () => {
    const rows = toSplitRows(diffLines('a\nb\nc', 'a\nB\nB2\nc'));
    expect(rows).toEqual([
      { left: { type: 'equal', text: 'a', line: 1 }, right: { type: 'equal', text: 'a', line: 1 } },
      { left: { type: 'remove', text: 'b', line: 2 }, right: { type: 'add', text: 'B', line: 2 } },
      { left: undefined, right: { type: 'add', text: 'B2', line: 3 } },
      { left: { type: 'equal', text: 'c', line: 3 }, right: { type: 'equal', text: 'c', line: 4 } },
    ]);
  });

  it('collapses long unchanged runs', () => {
    const oldText = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n');
    const newText = oldText.replace('l10', 'changed');
    const segments = collapseUnchanged(diffLines(oldText, newText), (l) => l.type !== 'equal', 2);
    expect(segments.map((s) => (s.kind === 'gap' ? `gap${s.count}` : `rows${s.rows.length}`))).toEqual([
      'gap8',
      'rows6',
      'gap7',
    ]);
  });
});
