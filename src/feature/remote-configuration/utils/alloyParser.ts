/**
 * A small, tolerant parser for the Alloy configuration syntax.
 *
 * It only extracts what the UI needs: the block tree (name, label, line range) and the component
 * references used inside attribute expressions (e.g. `forward_to = [loki.write.default.receiver]`).
 * Full syntax validation is done by the backend (ValidatePipeline).
 */

export type TokenType = 'ident' | 'string' | 'number' | 'punct' | 'op';

export interface Token {
  type: TokenType;
  value: string;
  line: number;
  column: number;
}

export interface AlloyReference {
  /** Dotted attribute path inside the block, e.g. `.output.metrics` or `.forward_to`. */
  attributePath: string;
  /** Dotted reference, e.g. `prometheus.remote_write.default.receiver`. */
  target: string;
  line: number;
}

export interface AlloyBlock {
  /** Dotted block name, e.g. `prometheus.scrape`. */
  name: string;
  label?: string;
  /** 1-based line numbers. */
  startLine: number;
  endLine: number;
  children: AlloyBlock[];
  /** References found directly in this block's attributes (not in child blocks). */
  references: AlloyReference[];
  attributes: string[];
}

export interface AlloyDocument {
  blocks: AlloyBlock[];
  errors: string[];
}

const PUNCT = new Set(['{', '}', '[', ']', '(', ')', ',', '.', ':', '?']);
const OPERATORS = ['==', '!=', '<=', '>=', '&&', '||', '=', '<', '>', '+', '-', '*', '/', '%', '^', '!'];

export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = src.length;

  const advance = (count: number) => {
    for (let k = 0; k < count && i < n; k++) {
      if (src[i] === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      i++;
    }
  };

  while (i < n) {
    const c = src[i];
    // whitespace
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      advance(1);
      continue;
    }
    // comments
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') {
        advance(1);
      }
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      advance(2);
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        advance(1);
      }
      advance(2);
      continue;
    }
    const startLine = line;
    const startCol = col;
    // strings
    if (c === '"') {
      let value = '';
      advance(1);
      while (i < n && src[i] !== '"' && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < n) {
          value += src[i + 1];
          advance(2);
          continue;
        }
        value += src[i];
        advance(1);
      }
      advance(1);
      tokens.push({ type: 'string', value, line: startLine, column: startCol });
      continue;
    }
    if (c === '`') {
      let value = '';
      advance(1);
      while (i < n && src[i] !== '`') {
        value += src[i];
        advance(1);
      }
      advance(1);
      tokens.push({ type: 'string', value, line: startLine, column: startCol });
      continue;
    }
    // identifiers
    if (/[A-Za-z_]/.test(c)) {
      let value = '';
      while (i < n && /[A-Za-z0-9_]/.test(src[i])) {
        value += src[i];
        advance(1);
      }
      tokens.push({ type: 'ident', value, line: startLine, column: startCol });
      continue;
    }
    // numbers
    if (/[0-9]/.test(c)) {
      let value = '';
      while (i < n && /[0-9.eExX_a-fA-F]/.test(src[i])) {
        value += src[i];
        advance(1);
      }
      tokens.push({ type: 'number', value, line: startLine, column: startCol });
      continue;
    }
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    if (op) {
      tokens.push({ type: 'op', value: op, line: startLine, column: startCol });
      advance(op.length);
      continue;
    }
    if (PUNCT.has(c)) {
      tokens.push({ type: 'punct', value: c, line: startLine, column: startCol });
      advance(1);
      continue;
    }
    // unknown character: skip
    advance(1);
  }
  return tokens;
}

const CONTINUATION_OPS = new Set([
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '!',
]);

class Parser {
  private pos = 0;
  readonly errors: string[] = [];

  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private isPunct(tok: Token | undefined, value: string): boolean {
    return !!tok && tok.type === 'punct' && tok.value === value;
  }

  parseBody(closing: boolean): { blocks: AlloyBlock[]; refs: AlloyReference[]; attributes: string[]; end: number } {
    const blocks: AlloyBlock[] = [];
    const refs: AlloyReference[] = [];
    const attributes: string[] = [];
    let end = this.peek()?.line ?? 1;

    while (this.pos < this.tokens.length) {
      const tok = this.peek()!;
      if (this.isPunct(tok, '}')) {
        if (closing) {
          end = tok.line;
          this.pos++;
          return { blocks, refs, attributes, end };
        }
        this.errors.push(`${tok.line}:${tok.column}: unexpected "}"`);
        this.pos++;
        continue;
      }
      if (tok.type !== 'ident') {
        this.errors.push(`${tok.line}:${tok.column}: unexpected "${tok.value}"`);
        this.pos++;
        continue;
      }
      // Read a dotted name.
      const startTok = tok;
      const parts = [tok.value];
      this.pos++;
      while (this.isPunct(this.peek(), '.') && this.peek(1)?.type === 'ident') {
        parts.push(this.peek(1)!.value);
        this.pos += 2;
      }
      const next = this.peek();
      if (next && next.type === 'op' && next.value === '=' && parts.length === 1) {
        // Attribute statement.
        this.pos++;
        attributes.push(parts[0]);
        for (const r of this.parseExpression()) {
          refs.push({ ...r, attributePath: `.${parts[0]}${r.attributePath}` });
        }
        continue;
      }
      let label: string | undefined;
      if (next && next.type === 'string') {
        label = next.value;
        this.pos++;
      }
      if (this.isPunct(this.peek(), '{')) {
        this.pos++;
        const name = parts.join('.');
        const body = this.parseBody(true);
        blocks.push({
          name,
          label,
          startLine: startTok.line,
          endLine: body.end,
          children: body.blocks,
          references: body.refs,
          attributes: body.attributes,
        });
        end = body.end;
        continue;
      }
      this.errors.push(`${startTok.line}:${startTok.column}: expected "{" or "=" after "${parts.join('.')}"`);
    }
    if (closing) {
      this.errors.push('unexpected end of file, expected "}"');
    }
    return { blocks, refs, attributes, end };
  }

  /** Consumes an attribute expression and returns the references it contains. */
  private parseExpression(): AlloyReference[] {
    const refs: AlloyReference[] = [];
    let depth = 0;
    let prev: Token | undefined;
    // Stack of object keys so references inside `{ key = value }` keep a path.
    while (this.pos < this.tokens.length) {
      const tok = this.peek()!;
      if (depth === 0 && prev) {
        // End of the expression: a new line that does not continue an operator or open bracket.
        const continues =
          (prev.type === 'op' && CONTINUATION_OPS.has(prev.value)) ||
          (prev.type === 'punct' && (prev.value === ',' || prev.value === '.'));
        if (tok.line > prev.line && !continues) {
          break;
        }
        if (this.isPunct(tok, '}')) {
          break;
        }
      }
      if (tok.type === 'punct' && (tok.value === '{' || tok.value === '[' || tok.value === '(')) {
        depth++;
      } else if (tok.type === 'punct' && (tok.value === '}' || tok.value === ']' || tok.value === ')')) {
        if (depth === 0) {
          break;
        }
        depth--;
      }
      if (tok.type === 'ident' && !(prev && this.isPunct(prev, '.'))) {
        // Possible reference: ident(.ident)+ not followed by "(" (function call).
        const parts = [tok.value];
        let j = this.pos + 1;
        while (this.isPunct(this.tokens[j], '.') && this.tokens[j + 1]?.type === 'ident') {
          parts.push(this.tokens[j + 1].value);
          j += 2;
        }
        const after = this.tokens[j];
        const isCall = this.isPunct(after, '(');
        if (parts.length >= 2 && !isCall) {
          refs.push({ attributePath: '', target: parts.join('.'), line: tok.line });
        }
        prev = this.tokens[j - 1];
        this.pos = j;
        continue;
      }
      prev = tok;
      this.pos++;
    }
    return refs;
  }
}

/** Parses Alloy configuration text into its block tree. Never throws. */
export function parseAlloy(src: string): AlloyDocument {
  const parser = new Parser(tokenize(src));
  const body = parser.parseBody(false);
  return { blocks: body.blocks, errors: parser.errors };
}

export function blockId(block: Pick<AlloyBlock, 'name' | 'label'>): string {
  return block.label ? `${block.name}.${block.label}` : block.name;
}

/** Collects references of a block and all of its nested blocks, with the nested path prefixed. */
export function collectBlockReferences(block: AlloyBlock, prefix = ''): AlloyReference[] {
  const out: AlloyReference[] = block.references.map((r) => ({ ...r, attributePath: `${prefix}${r.attributePath}` }));
  for (const child of block.children) {
    out.push(...collectBlockReferences(child, `${prefix}.${child.name}`));
  }
  return out;
}

/** Map of top-level block id → 1-based line range, used to jump from the graph to the editor. */
export function findBlockPositions(src: string): Map<string, { startLine: number; endLine: number }> {
  const out = new Map<string, { startLine: number; endLine: number }>();
  for (const block of parseAlloy(src).blocks) {
    out.set(blockId(block), { startLine: block.startLine, endLine: block.endLine });
  }
  return out;
}
