/**
 * Helpers for pipeline matchers ("matching attributes").
 *
 * The server stores matchers in a canonical quoted wire form (`key="value"`, `!=`, `=~`, `!~`).
 * The editing UI works with unquoted `key=value` strings or with structured rows.
 */

export const MATCHER_OPERATORS = ['=', '!=', '=~', '!~'] as const;
export type MatcherOperator = (typeof MATCHER_OPERATORS)[number];

export const MAX_MATCHERS = 10;

export interface MatcherParts {
  name: string;
  operator: MatcherOperator;
  value: string;
}

/** One editable row of the matching attributes editor. */
export interface MatcherRow extends MatcherParts {
  id: string;
}

export const OPERATOR_LABELS: Record<MatcherOperator, string> = {
  '=': 'Equals',
  '!=': 'Not equals',
  '=~': 'Matches regex',
  '!~': 'Does not match regex',
};

// Name is everything up to the first operator character; the operator is the longest match.
const MATCHER_RE = /^\s*([^=!~\s]+)\s*(=~|!~|!=|=)\s*([\s\S]*?)\s*$/;

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1).replace(/\\(["'\\])/g, '$1');
    }
  }
  return value;
}

function escapeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Parses `key="value"` / `key=value` (any operator) into its parts. */
export function parseMatcher(matcher: string): MatcherParts | undefined {
  const m = MATCHER_RE.exec(matcher);
  if (!m) {
    return undefined;
  }
  return { name: m[1], operator: m[2] as MatcherOperator, value: unquote(m[3]) };
}

/** Formats parts into the canonical quoted wire form. */
export function formatMatcher({ name, operator, value }: MatcherParts): string {
  return `${name}${operator}"${escapeValue(value)}"`;
}

/** Unquoted display form, e.g. for compact chips. */
export function formatMatcherUnquoted({ name, operator, value }: MatcherParts): string {
  return `${name}${operator}${value}`;
}

/** Normalizes any matcher list into quoted wire form, dropping entries that cannot be parsed. */
export function quoteMatchers(matchers: string[] = []): string[] {
  return matchers
    .map(parseMatcher)
    .filter((p): p is MatcherParts => !!p)
    .map(formatMatcher);
}

/** Strips quotes from the values of a matcher list. */
export function unquoteMatchers(matchers: string[] = []): string[] {
  return matchers
    .map(parseMatcher)
    .filter((p): p is MatcherParts => !!p)
    .map(formatMatcherUnquoted);
}

let rowSeq = 0;
export function newRowId(): string {
  rowSeq += 1;
  return `matcher-${Date.now().toString(36)}-${rowSeq}`;
}

export function emptyMatcherRow(): MatcherRow {
  return { id: newRowId(), name: '', operator: '=', value: '' };
}

export function matchersToRows(matchers: string[] = []): MatcherRow[] {
  return matchers
    .map(parseMatcher)
    .filter((p): p is MatcherParts => !!p)
    .map((p) => ({ ...p, id: newRowId() }));
}

/**
 * Converts editor rows into quoted matchers. Rows without an attribute name are skipped; an empty
 * value is meaningful (e.g. `env!=""` means "attribute env is set").
 */
export function rowsToMatchers(rows: MatcherRow[]): string[] {
  return rows.filter((r) => r.name.trim() !== '').map((r) => formatMatcher({ ...r, name: r.name.trim() }));
}

/** Returns an error message for an invalid row, or undefined when the row is valid. */
export function validateMatcherRow(row: MatcherParts): string | undefined {
  if (!row.name.trim()) {
    return undefined;
  }
  if (/[=!~\s"]/.test(row.name.trim())) {
    return 'Spaces, quotes and the characters = ! ~ are not allowed in an attribute name';
  }
  if (row.operator === '=~' || row.operator === '!~') {
    try {
      new RegExp(`^(?:${row.value})$`);
    } catch {
      return 'This regular expression does not compile';
    }
  }
  return undefined;
}

export const PIPELINE_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export const NAME_ERROR_MESSAGE =
  'Use only letters, digits and underscores for the name, and begin it with a letter or an underscore.';

/** Returns an error message when the pipeline name is invalid. */
export function validatePipelineName(name: string): string | undefined {
  if (!name) {
    return 'Name is required';
  }
  return PIPELINE_NAME_RE.test(name) ? undefined : NAME_ERROR_MESSAGE;
}

/** Turns an arbitrary string into a valid pipeline name (used for defaults and duplicates). */
export function toPipelineName(input: string): string {
  let name = input.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/_+/g, '_');
  if (!name || /^[0-9]/.test(name)) {
    name = `_${name}`;
  }
  return name;
}

/**
 * Client-side evaluation of matchers against a set of attributes. Mirrors the backend: every matcher
 * must match; regexes are fully anchored; a missing attribute behaves like an empty string.
 */
export function matchesAttributes(matchers: string[], attributes: Record<string, string>): boolean {
  return matchers.every((raw) => {
    const m = parseMatcher(raw);
    if (!m) {
      return false;
    }
    const actual = attributes[m.name] ?? '';
    switch (m.operator) {
      case '=':
        return actual === m.value;
      case '!=':
        return actual !== m.value;
      case '=~':
      case '!~': {
        let re: RegExp;
        try {
          re = new RegExp(`^(?:${m.value})$`);
        } catch {
          return false;
        }
        const ok = re.test(actual);
        return m.operator === '=~' ? ok : !ok;
      }
      default:
        return false;
    }
  });
}
