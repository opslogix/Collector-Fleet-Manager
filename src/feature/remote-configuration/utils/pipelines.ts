import { Code, ConnectError } from '@connectrpc/connect';
import { Timestamp, timestampDate } from '@bufbuild/protobuf/wkt';

import { dateTimeFormat, dateTimeFormatTimeAgo } from '@grafana/data';

import {
  PIPELINE_HISTORY_DETAIL_URL,
  PIPELINES_HISTORY_URL,
  REMOTE_CONFIGURATION_URL,
  UPDATE_CONFIGURATION_URL,
  CREATE_CONFIGURATION_URL,
} from '../../../constants';
import { Pipeline, PipelineRevision_Operation, PipelineSource_SourceType } from '../../../gen/pipeline/v2/pipeline_pb';

// ---------------------------------------------------------------------------------------------------------------------
// Search params
// ---------------------------------------------------------------------------------------------------------------------

export const pipelineNameSearchParam = 'pipeline_name';
export const pipelineTabSearchParam = 'pipeline_tab';
export const pipelineActiveSearchParam = 'activeFilter';
export const filterParam = 'filter';
export const revisionIdParam = 'revisionId';
export const pipelineIdParam = 'pipelineId';
export const fromParam = 'from';
export const duplicateParam = 'duplicate';
/** Parameter used by the Inventory to open a collector's details. */
export const collectorIdSearchParam = 'collector_id';

export const NavigationOrigin = { Drawer: 'drawer' } as const;

export enum PipelineDrawerTabs {
  Overview = 'overview',
  Configuration = 'configuration',
  MatchedCollectors = 'matched-collectors',
}

// ---------------------------------------------------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------------------------------------------------

export function buildPipelinesHistoryUrl(filter?: string | null): string {
  const params = new URLSearchParams();
  if (filter) {
    params.set(filterParam, filter);
  }
  const query = params.toString();
  return query ? `${PIPELINES_HISTORY_URL}?${query}` : PIPELINES_HISTORY_URL;
}

export function buildPipelineHistoryDetailUrl({
  pipelineId,
  revisionId,
  filter,
  from,
}: {
  pipelineId: string;
  revisionId?: string;
  filter?: string | null;
  from?: (typeof NavigationOrigin)[keyof typeof NavigationOrigin];
}): string {
  const params = new URLSearchParams({ [pipelineIdParam]: pipelineId });
  if (filter) {
    params.set(filterParam, filter);
  }
  if (revisionId) {
    params.set(revisionIdParam, revisionId);
  }
  if (from) {
    params.set(fromParam, from);
  }
  return `${PIPELINE_HISTORY_DETAIL_URL}?${params}`;
}

export function buildPipelineDrawerUrl(pipelineName: string, tab?: PipelineDrawerTabs): string {
  const params = new URLSearchParams({ [pipelineNameSearchParam]: pipelineName });
  if (tab) {
    params.set(pipelineTabSearchParam, tab);
  }
  return `${REMOTE_CONFIGURATION_URL}?${params}`;
}

export function buildUpdateConfigurationUrl(id: string): string {
  return `${UPDATE_CONFIGURATION_URL}/${encodeURIComponent(id)}`;
}

export function buildDuplicateConfigurationUrl(id: string): string {
  return `${CREATE_CONFIGURATION_URL}?${new URLSearchParams({ [duplicateParam]: id })}`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Pipeline sources
// ---------------------------------------------------------------------------------------------------------------------

export const SELF_MONITORING_PIPELINE_NAME_PREFIX = 'self_monitoring_';
export const FLEET_MANAGEMENT_INIT_SOURCE_NAMESPACE = 'fleet-management-init';

export const SOURCE_LABELS: Partial<Record<PipelineSource_SourceType, string>> = {
  [PipelineSource_SourceType.GIT]: 'GitHub',
  [PipelineSource_SourceType.TERRAFORM]: 'Terraform',
  [PipelineSource_SourceType.GRAFANA]: 'Grafana',
};

export function getSourceLabel(pipeline: Pick<Pipeline, 'source'> | undefined): string | undefined {
  const type = pipeline?.source?.type;
  return type !== undefined ? SOURCE_LABELS[type] : undefined;
}

export function isSelfMonitoringPipeline(pipeline: Pick<Pipeline, 'name'>): boolean {
  return pipeline.name.startsWith(SELF_MONITORING_PIPELINE_NAME_PREFIX);
}

/** Git and Terraform pipelines are managed outside Fleet Management and are read-only here. */
export function isPipelineSourceReadOnly(pipeline: Pick<Pipeline, 'source'> | undefined): boolean {
  const type = pipeline?.source?.type;
  return type === PipelineSource_SourceType.GIT || type === PipelineSource_SourceType.TERRAFORM;
}

export function isPipelineDuplicateDisabled(pipeline: Pick<Pipeline, 'name' | 'source'>): boolean {
  if (isSelfMonitoringPipeline(pipeline)) {
    return false;
  }
  return isPipelineSourceReadOnly(pipeline);
}

export const EXTERNALLY_MANAGED_DUPLICATE_DENIED_TEXT =
  'Copying is unavailable for pipelines that Git or Terraform owns';

export function managedSourceBannerText(label: string): string {
  return `${label} owns this pipeline. Anything you change here diverges from ${label} and gets replaced the next time it syncs, so make your edits in ${label} instead.`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------------------

export function toDate(ts: Timestamp | undefined): Date | undefined {
  return ts ? timestampDate(ts) : undefined;
}

/** `YYYY-MM-DD HH:mm:ss` in the user's timezone. */
export function formatDateTime(date: Date | undefined): string {
  return date ? dateTimeFormat(date, { format: 'YYYY-MM-DD HH:mm:ss' }) : '';
}

export function formatTimeAgo(date: Date | undefined): string {
  return date ? dateTimeFormatTimeAgo(date) : 'N/A';
}

export function getModifiedDate(item: { updatedAt?: Timestamp; createdAt?: Timestamp }): Date | undefined {
  return toDate(item.updatedAt ?? item.createdAt);
}

// ---------------------------------------------------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------------------------------------------------

export function getOperationText(operation: PipelineRevision_Operation | number): string {
  switch (operation) {
    case PipelineRevision_Operation.INSERT:
      return 'Created';
    case PipelineRevision_Operation.UPDATE:
      return 'Updated';
    case PipelineRevision_Operation.DELETE:
      return 'Deleted';
    default:
      return 'Unknown';
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------------------------

export interface EditorAnnotation {
  /** 1-based line. */
  line: number;
  /** 1-based column. */
  column: number;
  endLine?: number;
  endColumn?: number;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Extracts `line:column: message` annotations from server error messages such as
 * `pipeline contents are invalid: 3:5: expected "}"`. Multiple errors may be joined with "; ".
 */
export function parseErrorAnnotations(message: string | undefined): EditorAnnotation[] {
  if (!message) {
    return [];
  }
  const out: EditorAnnotation[] = [];
  const re = /(?:^|[\s;:])(?:line\s+)?(\d+):(\d+):\s*([^;]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(message)) !== null) {
    out.push({ line: Number(m[1]), column: Number(m[2]), message: m[3].trim(), severity: 'error' });
  }
  if (out.length === 0) {
    const lineOnly = /line\s+(\d+)(?:,\s*column\s+(\d+))?:\s*(.+)/i.exec(message);
    if (lineOnly) {
      out.push({
        line: Number(lineOnly[1]),
        column: lineOnly[2] ? Number(lineOnly[2]) : 1,
        message: lineOnly[3].trim(),
        severity: 'error',
      });
    }
  }
  return out;
}

export function isConnectCode(error: unknown, code: Code): boolean {
  return error instanceof ConnectError && error.code === code;
}

/** User-facing explanation for common write errors. */
export function describeWriteError(error: unknown): string | undefined {
  if (isConnectCode(error, Code.AlreadyExists)) {
    return 'That name is already taken by another pipeline. Pick a new one.';
  }
  if (isConnectCode(error, Code.ResourceExhausted)) {
    return 'The pipeline limit is used up. Remove pipelines you no longer need, or increase the limit in the plugin settings.';
  }
  if (isConnectCode(error, Code.PermissionDenied)) {
    return 'Your role is not allowed to modify pipelines.';
  }
  return undefined;
}
