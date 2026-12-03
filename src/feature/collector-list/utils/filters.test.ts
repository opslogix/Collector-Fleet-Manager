import { CollectorType, ListCollectorsRequest_SortBy } from '../../../gen/collector/v2/collector_pb';
import { AttributeOperator, ColumnId, InventoryFilters, StatusFilterValue } from '../types';
import {
  attributeFiltersToMatchers,
  buildListFilter,
  filterToMatcher,
  filterToUrlValue,
  hasAnyFilter,
  hasNonSearchFilters,
  parseMatcher,
  parseStatusParams,
  quoteMatcherValue,
  sortToRequest,
  urlValuesToFilters,
  validateAttributeName,
  validateAttributeValue,
} from './filters';

const empty: InventoryFilters = { search: '', statuses: [], collectorType: null, attributes: [] };

describe('matcher quoting', () => {
  it('quotes values in the wire form', () => {
    expect(filterToMatcher({ name: 'env', operator: AttributeOperator.Equals, value: 'prod' })).toBe('env="prod"');
    expect(filterToMatcher({ name: 'team', operator: AttributeOperator.NotMatches, value: 'a|b' })).toBe('team!~"a|b"');
  });

  it('escapes quotes and backslashes like Go strconv.Quote', () => {
    expect(quoteMatcherValue('say "hi"')).toBe('"say \\"hi\\""');
    expect(quoteMatcherValue('C:\\dir')).toBe('"C:\\\\dir"');
    expect(quoteMatcherValue('')).toBe('""');
  });

  it('skips rows without a name but keeps empty values', () => {
    expect(
      attributeFiltersToMatchers([
        { id: '1', name: '', operator: AttributeOperator.Equals, value: 'x' },
        { id: '2', name: 'region', operator: AttributeOperator.NotEquals, value: '' },
      ])
    ).toEqual(['region!=""']);
  });
});

describe('parseMatcher', () => {
  it.each([
    ['env=prod', 'env', AttributeOperator.Equals, 'prod'],
    ['env!=prod', 'env', AttributeOperator.NotEquals, 'prod'],
    ['env=~pr.*', 'env', AttributeOperator.Matches, 'pr.*'],
    ['env!~"pr od"', 'env', AttributeOperator.NotMatches, 'pr od'],
    ['collector.os="linux"', 'collector.os', AttributeOperator.Equals, 'linux'],
    ['k=a=b', 'k', AttributeOperator.Equals, 'a=b'],
  ])('parses %s', (raw, name, operator, value) => {
    expect(parseMatcher(raw)).toEqual({ name, operator, value });
  });

  it('rejects input without a name or operator', () => {
    expect(parseMatcher('=x')).toBeUndefined();
    expect(parseMatcher('novalue')).toBeUndefined();
  });

  it('round-trips through the URL form', () => {
    const filter = { id: 'x', name: 'env', operator: AttributeOperator.Matches, value: 'prod|dev' };
    const [parsed] = urlValuesToFilters([filterToUrlValue(filter)]);
    expect(parsed).toMatchObject({ name: 'env', operator: AttributeOperator.Matches, value: 'prod|dev' });
  });
});

describe('parseStatusParams', () => {
  it('accepts repeated and comma separated values, ignores unknown ones and duplicates', () => {
    expect(parseStatusParams(['healthy,Warning', 'bogus', 'healthy'])).toEqual([
      StatusFilterValue.Healthy,
      StatusFilterValue.Warning,
    ]);
  });

  it('maps the Overview "offline" slice to inactive', () => {
    expect(parseStatusParams(['offline'])).toEqual([StatusFilterValue.Inactive]);
    expect(parseStatusParams(['inactive'])).toEqual([StatusFilterValue.Inactive]);
  });
});

describe('buildListFilter', () => {
  it('splits health statuses from activity states', () => {
    const filter = buildListFilter({
      ...empty,
      statuses: [StatusFilterValue.Error, StatusFilterValue.Inactive, StatusFilterValue.Healthy],
    });
    expect(filter.statuses).toEqual(['error', 'healthy']);
    expect(filter.activityStates).toEqual(['inactive']);
  });

  it('passes the trimmed search as id and maps the collector type', () => {
    const filter = buildListFilter({
      ...empty,
      search: '  host-1 ',
      collectorType: 'otel',
      attributes: [{ id: '1', name: 'env', operator: AttributeOperator.Equals, value: 'prod' }],
    });
    expect(filter).toEqual({
      matchers: ['env="prod"'],
      statuses: [],
      activityStates: [],
      id: 'host-1',
      collectorType: CollectorType.OTEL,
    });
  });

  it('omits optional fields when unset', () => {
    expect(buildListFilter(empty)).toEqual({ matchers: [], statuses: [], activityStates: [] });
    expect(hasAnyFilter(empty)).toBe(false);
    expect(hasAnyFilter({ ...empty, search: 'a' })).toBe(true);
    expect(hasNonSearchFilters({ ...empty, search: 'a' })).toBe(false);
  });
});

describe('sortToRequest', () => {
  it('maps the sortable columns', () => {
    expect(sortToRequest({ id: ColumnId.ID, desc: false })).toEqual({
      sortBy: ListCollectorsRequest_SortBy.ID,
      sortDescending: false,
    });
    expect(sortToRequest({ id: ColumnId.LastModified, desc: true })).toEqual({
      sortBy: ListCollectorsRequest_SortBy.LAST_MODIFIED,
      sortDescending: true,
    });
  });
});

describe('attribute validation', () => {
  it('rejects reserved, invalid and too long names', () => {
    expect(validateAttributeName('collector.os')).toMatch(/reserved/);
    expect(validateAttributeName('1abc')).toBeDefined();
    expect(validateAttributeName('a'.repeat(64))).toMatch(/63/);
    expect(validateAttributeName('team/app-name.v2')).toBeUndefined();
  });

  it('limits value length', () => {
    expect(validateAttributeValue('x'.repeat(63))).toBeUndefined();
    expect(validateAttributeValue('x'.repeat(64))).toBeDefined();
  });
});
