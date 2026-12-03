import { buildPipelineHistoryDetailUrl, buildPipelinesHistoryUrl, parseErrorAnnotations } from '../pipelines';

describe('pipeline utils', () => {
  it('parses server error locations', () => {
    expect(parseErrorAnnotations('pipeline contents are invalid: 3:5: expected "}"')).toEqual([
      { line: 3, column: 5, message: 'expected "}"', severity: 'error' },
    ]);
    expect(parseErrorAnnotations('1:2: a; 4:1: b').map((a) => [a.line, a.message])).toEqual([
      [1, 'a'],
      [4, 'b'],
    ]);
    expect(parseErrorAnnotations('something else')).toEqual([]);
  });

  it('builds history urls with encoded params', () => {
    expect(buildPipelinesHistoryUrl('a&b')).toMatch(/pipelines-history\?filter=a%26b$/);
    expect(buildPipelineHistoryDetailUrl({ pipelineId: '7', revisionId: '3', filter: 'x' })).toMatch(
      /pipeline-history-detail\?pipelineId=7&filter=x&revisionId=3$/
    );
  });
});
