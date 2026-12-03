import {
  formatMatcher,
  matchersToRows,
  matchesAttributes,
  parseMatcher,
  quoteMatchers,
  rowsToMatchers,
  toPipelineName,
  unquoteMatchers,
  validateMatcherRow,
  validatePipelineName,
} from '../matchers';

describe('matchers', () => {
  it('parses quoted and unquoted matchers with every operator', () => {
    expect(parseMatcher('collector.os="linux"')).toEqual({ name: 'collector.os', operator: '=', value: 'linux' });
    expect(parseMatcher('env!=prod')).toEqual({ name: 'env', operator: '!=', value: 'prod' });
    expect(parseMatcher('team=~"a|b"')).toEqual({ name: 'team', operator: '=~', value: 'a|b' });
    expect(parseMatcher("region!~'eu-.*'")).toEqual({ name: 'region', operator: '!~', value: 'eu-.*' });
    expect(parseMatcher('env!=""')).toEqual({ name: 'env', operator: '!=', value: '' });
    expect(parseMatcher('garbage')).toBeUndefined();
  });

  it('keeps operator characters that appear in the value', () => {
    expect(parseMatcher('path="a=b"')).toEqual({ name: 'path', operator: '=', value: 'a=b' });
  });

  it('quotes and unquotes lists', () => {
    expect(quoteMatchers(['a=b', 'c!~"d.*"'])).toEqual(['a="b"', 'c!~"d.*"']);
    expect(unquoteMatchers(['a="b"', 'c=~"x|y"'])).toEqual(['a=b', 'c=~x|y']);
    expect(formatMatcher({ name: 'a', operator: '=', value: 'say "hi"' })).toBe('a="say \\"hi\\""');
    expect(parseMatcher(formatMatcher({ name: 'a', operator: '=', value: 'say "hi"' }))?.value).toBe('say "hi"');
  });

  it('round-trips rows and drops rows without a name', () => {
    const rows = matchersToRows(['collector.os="linux"', 'env!=""']);
    expect(rows).toHaveLength(2);
    expect(rowsToMatchers([...rows, { id: 'x', name: ' ', operator: '=', value: 'v' }])).toEqual([
      'collector.os="linux"',
      'env!=""',
    ]);
  });

  it('validates rows', () => {
    expect(validateMatcherRow({ name: 'env', operator: '=~', value: '(' })).toBe(
      'This regular expression does not compile'
    );
    expect(validateMatcherRow({ name: 'bad name', operator: '=', value: 'x' })).toMatch(
      /not allowed in an attribute name/
    );
    expect(validateMatcherRow({ name: 'env', operator: '=', value: 'x' })).toBeUndefined();
  });

  it('evaluates matchers like the backend', () => {
    const attrs = { 'collector.os': 'linux', env: 'prod' };
    expect(matchesAttributes(['collector.os="linux"'], attrs)).toBe(true);
    expect(matchesAttributes(['collector.os="linux"', 'env!="prod"'], attrs)).toBe(false);
    expect(matchesAttributes(['env=~"pr.*"'], attrs)).toBe(true);
    expect(matchesAttributes(['env=~"pr"'], attrs)).toBe(false);
    expect(matchesAttributes(['team!~".+"'], attrs)).toBe(true);
  });

  it('validates and builds pipeline names', () => {
    expect(validatePipelineName('linux_node')).toBeUndefined();
    expect(validatePipelineName('1abc')).toBeDefined();
    expect(validatePipelineName('a-b')).toBeDefined();
    expect(validatePipelineName('')).toBe('Name is required');
    expect(toPipelineName('my-pipeline copy')).toBe('my_pipeline_copy');
    expect(toPipelineName('9lives')).toBe('_9lives');
  });
});
