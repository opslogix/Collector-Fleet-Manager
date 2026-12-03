import type { Monaco } from '@grafana/ui';

export const ALLOY_LANGUAGE_ID = 'alloy';

let registered = false;

/** Registers a Monarch tokenizer for the Alloy configuration syntax (once per page). */
export function registerAlloyLanguage(monaco: Monaco): void {
  if (registered || monaco.languages.getLanguages().some((l) => l.id === ALLOY_LANGUAGE_ID)) {
    registered = true;
    return;
  }
  registered = true;
  monaco.languages.register({ id: ALLOY_LANGUAGE_ID, extensions: ['.alloy'], aliases: ['Alloy', 'alloy'] });
  monaco.languages.setLanguageConfiguration(ALLOY_LANGUAGE_ID, {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
      ['(', ')'],
    ],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string'] },
      { open: '`', close: '`', notIn: ['string'] },
    ],
    surroundingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
    ],
    indentationRules: {
      increaseIndentPattern: /^.*(\{|\[|\()[^}\])]*$/,
      decreaseIndentPattern: /^\s*(\}|\]|\)).*$/,
    },
  });
  monaco.languages.setMonarchTokensProvider(ALLOY_LANGUAGE_ID, {
    defaultToken: '',
    keywords: ['true', 'false', 'null'],
    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        // Block header: dotted name followed by an optional label and "{".
        [/^\s*[a-zA-Z_][\w]*(\.[a-zA-Z_][\w]*)*(?=\s*("[^"]*"\s*)?\{)/, 'type'],
        // Attribute name.
        [/[a-zA-Z_][\w]*(?=\s*=(?!=))/, 'variable'],
        // Function calls such as sys.env("X").
        [/[a-zA-Z_][\w]*(\.[a-zA-Z_][\w]*)*(?=\s*\()/, 'predefined'],
        [
          /[a-zA-Z_][\w]*/,
          {
            cases: {
              '@keywords': 'keyword',
              '@default': 'identifier',
            },
          },
        ],
        [/"/, 'string', '@string'],
        [/`/, 'string', '@rawstring'],
        [/\d+(\.\d+)?([eE][-+]?\d+)?/, 'number'],
        [/[{}[\]()]/, '@brackets'],
        [/[=!<>+\-*/%^&|]+/, 'operator'],
        [/[,.:?]/, 'delimiter'],
      ],
      comment: [
        [/[^/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[/*]/, 'comment'],
      ],
      string: [
        [/[^\\"]+/, 'string'],
        [/\\./, 'string.escape'],
        [/"/, 'string', '@pop'],
      ],
      rawstring: [
        [/[^`]+/, 'string'],
        [/`/, 'string', '@pop'],
      ],
    },
  });
}
