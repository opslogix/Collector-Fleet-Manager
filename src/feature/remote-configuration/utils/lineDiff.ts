/** Line-based diff used by the pipeline history compare view. */

export type DiffLineType = 'equal' | 'add' | 'remove';

export interface DiffLine {
  type: DiffLineType;
  text: string;
  /** 1-based line number in the old text (equal/remove). */
  oldLine?: number;
  /** 1-based line number in the new text (equal/add). */
  newLine?: number;
}

export interface SplitCell {
  type: DiffLineType;
  text: string;
  line: number;
}

export interface SplitRow {
  left?: SplitCell;
  right?: SplitCell;
}

/** Largest LCS table we build; beyond this the middle section is reported as replaced. */
const MAX_CELLS = 16_000_000;

export function splitLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  return text.replace(/\r\n/g, '\n').split('\n');
}

/** Computes a line diff between two texts (LCS on the section between the common prefix and suffix). */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start++;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) {
    out.push({ type: 'equal', text: a[i], oldLine: i + 1, newLine: i + 1 });
  }

  const n = endA - start;
  const m = endB - start;
  if (n > 0 || m > 0) {
    if (n === 0 || m === 0 || (n + 1) * (m + 1) > MAX_CELLS) {
      for (let i = start; i < endA; i++) {
        out.push({ type: 'remove', text: a[i], oldLine: i + 1 });
      }
      for (let j = start; j < endB; j++) {
        out.push({ type: 'add', text: b[j], newLine: j + 1 });
      }
    } else {
      // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB)
      const width = m + 1;
      const lcs = new Uint32Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          lcs[i * width + j] =
            a[start + i] === b[start + j]
              ? lcs[(i + 1) * width + j + 1] + 1
              : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
        }
      }
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (a[start + i] === b[start + j]) {
          out.push({ type: 'equal', text: a[start + i], oldLine: start + i + 1, newLine: start + j + 1 });
          i++;
          j++;
        } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
          out.push({ type: 'remove', text: a[start + i], oldLine: start + i + 1 });
          i++;
        } else {
          out.push({ type: 'add', text: b[start + j], newLine: start + j + 1 });
          j++;
        }
      }
      for (; i < n; i++) {
        out.push({ type: 'remove', text: a[start + i], oldLine: start + i + 1 });
      }
      for (; j < m; j++) {
        out.push({ type: 'add', text: b[start + j], newLine: start + j + 1 });
      }
    }
  }

  for (let i = endA, j = endB; i < a.length; i++, j++) {
    out.push({ type: 'equal', text: a[i], oldLine: i + 1, newLine: j + 1 });
  }
  return out;
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const l of lines) {
    if (l.type === 'add') {
      added++;
    } else if (l.type === 'remove') {
      removed++;
    }
  }
  return { added, removed };
}

/** Pairs removed and added lines of each change block into side-by-side rows. */
export function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.type === 'equal') {
      rows.push({
        left: { type: 'equal', text: line.text, line: line.oldLine! },
        right: { type: 'equal', text: line.text, line: line.newLine! },
      });
      i++;
      continue;
    }
    const removed: DiffLine[] = [];
    const added: DiffLine[] = [];
    while (i < lines.length && lines[i].type !== 'equal') {
      (lines[i].type === 'remove' ? removed : added).push(lines[i]);
      i++;
    }
    const count = Math.max(removed.length, added.length);
    for (let k = 0; k < count; k++) {
      const r = removed[k];
      const a = added[k];
      rows.push({
        left: r ? { type: 'remove', text: r.text, line: r.oldLine! } : undefined,
        right: a ? { type: 'add', text: a.text, line: a.newLine! } : undefined,
      });
    }
  }
  return rows;
}

export type CollapsedSegment<T> =
  { kind: 'rows'; rows: T[]; startIndex: number } | { kind: 'gap'; count: number; startIndex: number };

/**
 * Splits rows into visible segments around changes and collapsed gaps of unchanged rows.
 * `isChanged` decides which rows count as changes; `context` rows are kept around each change.
 */
export function collapseUnchanged<T>(
  rows: T[],
  isChanged: (row: T) => boolean,
  context = 3
): Array<CollapsedSegment<T>> {
  const keep = new Array<boolean>(rows.length).fill(false);
  rows.forEach((row, index) => {
    if (isChanged(row)) {
      for (let k = Math.max(0, index - context); k <= Math.min(rows.length - 1, index + context); k++) {
        keep[k] = true;
      }
    }
  });
  const segments: Array<CollapsedSegment<T>> = [];
  let index = 0;
  while (index < rows.length) {
    const start = index;
    if (keep[index]) {
      while (index < rows.length && keep[index]) {
        index++;
      }
      segments.push({ kind: 'rows', rows: rows.slice(start, index), startIndex: start });
    } else {
      while (index < rows.length && !keep[index]) {
        index++;
      }
      segments.push({ kind: 'gap', count: index - start, startIndex: start });
    }
  }
  return segments;
}
