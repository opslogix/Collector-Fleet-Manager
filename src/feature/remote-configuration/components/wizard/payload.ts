import type { MessageInitShape } from '@bufbuild/protobuf';

import { pipelineClient } from '../../../../api/transport';
import { PipelineSchema } from '../../../../gen/pipeline/v2/pipeline_pb';
import { Diagnostic } from '../../../../gen/collectorfleetmanager/v1/fleet_pb';
import { quoteMatchers } from '../../utils/matchers';
import { EditorAnnotation } from '../../utils/pipelines';
import { PipelineDraft, WizardMode } from './wizardState';

export type PipelineInit = MessageInitShape<typeof PipelineSchema>;

/** The pipeline sent to Create/UpdatePipeline for the current draft. */
export function draftToPipeline(draft: PipelineDraft, mode: WizardMode): PipelineInit {
  return {
    id: mode === 'update' ? draft.id : undefined,
    name: draft.name.trim(),
    contents: draft.contents,
    matchers: quoteMatchers(draft.matchers),
    enabled: draft.enabled,
    configType: draft.configType,
    metadata: draft.metadata ?? {},
    source: mode === 'update' ? draft.source : undefined,
  };
}

export function writePipeline(draft: PipelineDraft, mode: WizardMode, validateOnly: boolean) {
  const pipeline = draftToPipeline(draft, mode);
  return mode === 'update'
    ? pipelineClient.updatePipeline({ pipeline, validateOnly })
    : pipelineClient.createPipeline({ pipeline, validateOnly });
}

export function diagnosticToAnnotation(e: Diagnostic): EditorAnnotation | undefined {
  if (e.line <= 0) {
    return undefined;
  }
  return {
    line: e.line,
    column: Math.max(1, e.column),
    endLine: e.endLine || undefined,
    endColumn: e.endColumn || undefined,
    message: e.message,
    severity: 'error',
  };
}
