import { HistoryEntry } from '../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { PipelineRevision_Operation } from '../../../../gen/pipeline/v2/pipeline_pb';
import { formatDateTime, getOperationText, toDate } from '../../utils/pipelines';

export interface RevisionOption {
  value: string;
  label: string;
  description: string;
  revision: HistoryEntry;
  isLive: boolean;
}

/** Combobox options for a pipeline's revisions, newest first; the newest is "Live" unless deleted. */
export function buildRevisionOptions(revisions: HistoryEntry[]): RevisionOption[] {
  const sorted = [...revisions].sort(
    (a, b) =>
      (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0) ||
      Number(b.revisionId) - Number(a.revisionId)
  );
  const deleted = sorted.some((r) => r.operation === PipelineRevision_Operation.DELETE);
  return sorted.map((r, index) => {
    const isLive = index === 0 && !deleted;
    const when = formatDateTime(toDate(r.createdAt));
    return {
      value: r.revisionId,
      label: isLive ? `${when} (Live)` : when,
      description: `Revision ${r.revisionId} · ${getOperationText(r.operation)}${r.author ? ` by ${r.author}` : ''}`,
      revision: r,
      isLive,
    };
  });
}

export function isPipelineDeleted(options: RevisionOption[]): boolean {
  return options.some((o) => o.revision.operation === PipelineRevision_Operation.DELETE);
}

/** Client-side text filter on name, id and matchers, like the cloud history view. */
export function filterRevisions(revisions: HistoryEntry[], filter: string): HistoryEntry[] {
  const f = filter.trim().toLowerCase();
  if (!f) {
    return revisions;
  }
  return revisions.filter(
    (r) =>
      r.snapshot?.name.toLowerCase().includes(f) ||
      r.snapshot?.id === f ||
      (r.snapshot?.id ?? '').includes(f) ||
      r.snapshot?.matchers.some((m) => m.toLowerCase().includes(f))
  );
}
