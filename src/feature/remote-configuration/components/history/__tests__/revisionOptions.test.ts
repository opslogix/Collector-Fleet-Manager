import { create } from '@bufbuild/protobuf';
import { timestampFromDate } from '@bufbuild/protobuf/wkt';

import { HistoryEntrySchema } from '../../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { PipelineRevision_Operation, PipelineSchema } from '../../../../../gen/pipeline/v2/pipeline_pb';
import { buildRevisionOptions, filterRevisions, isPipelineDeleted } from '../revisionOptions';

const rev = (
  id: string,
  minutesAgo: number,
  operation: PipelineRevision_Operation,
  name = 'p',
  matchers: string[] = []
) =>
  create(HistoryEntrySchema, {
    revisionId: id,
    operation,
    createdAt: timestampFromDate(new Date(Date.UTC(2026, 0, 1, 12, 0) - minutesAgo * 60_000)),
    snapshot: create(PipelineSchema, { id: '9', name, matchers, contents: `v${id}` }),
  });

describe('revision options', () => {
  it('sorts newest first and marks the live revision', () => {
    const options = buildRevisionOptions([
      rev('1', 30, PipelineRevision_Operation.INSERT),
      rev('3', 10, PipelineRevision_Operation.UPDATE),
      rev('2', 20, PipelineRevision_Operation.UPDATE),
    ]);
    expect(options.map((o) => o.value)).toEqual(['3', '2', '1']);
    expect(options[0].isLive).toBe(true);
    expect(options[0].label).toMatch(/\(Live\)$/);
    expect(options[1].description).toContain('Updated');
    expect(isPipelineDeleted(options)).toBe(false);
  });

  it('has no live revision once the pipeline is deleted', () => {
    const options = buildRevisionOptions([
      rev('1', 30, PipelineRevision_Operation.INSERT),
      rev('2', 10, PipelineRevision_Operation.DELETE),
    ]);
    expect(options.some((o) => o.isLive)).toBe(false);
    expect(isPipelineDeleted(options)).toBe(true);
  });

  it('filters revisions by name, id and matchers', () => {
    const revisions = [
      rev('1', 1, PipelineRevision_Operation.INSERT, 'linux_node', ['collector.os="linux"']),
      rev('2', 2, PipelineRevision_Operation.INSERT, 'other', ['env="prod"']),
    ];
    expect(filterRevisions(revisions, 'LINUX').map((r) => r.revisionId)).toEqual(['1']);
    expect(filterRevisions(revisions, 'env=').map((r) => r.revisionId)).toEqual(['2']);
    expect(filterRevisions(revisions, '9')).toHaveLength(2);
    expect(filterRevisions(revisions, '')).toHaveLength(2);
  });
});
