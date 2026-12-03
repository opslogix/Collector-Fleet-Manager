import { createContext, Dispatch, useContext } from 'react';

import type { JsonObject } from '@bufbuild/protobuf';

import { ConfigType, PipelineSource } from '../../../../gen/pipeline/v2/pipeline_pb';
import { getTemplate, Platform } from '../../templates/catalog';
import { EditorAnnotation } from '../../utils/pipelines';

export const SELECT_CONFIGURATION = 0;
export const DEFINE_CONFIGURATION = 1;
export const MATCH_TO_COLLECTORS = 2;

export interface WizardStep {
  name: string;
  done: boolean;
  enabled: boolean;
  visible: boolean;
}

export type WizardSteps = Record<number, WizardStep>;

export const newConfigurationSteps = (): WizardSteps => ({
  [SELECT_CONFIGURATION]: { name: 'Choose a starting point', done: false, enabled: true, visible: true },
  [DEFINE_CONFIGURATION]: { name: 'Write the pipeline', done: false, enabled: false, visible: true },
  [MATCH_TO_COLLECTORS]: { name: 'Target collectors', done: false, enabled: false, visible: true },
});

export const editConfigurationSteps = (): WizardSteps => ({
  [SELECT_CONFIGURATION]: { name: 'Choose a starting point', done: true, enabled: false, visible: false },
  [DEFINE_CONFIGURATION]: { name: 'Edit the pipeline', done: false, enabled: true, visible: true },
  [MATCH_TO_COLLECTORS]: { name: 'Target collectors', done: false, enabled: false, visible: true },
});

export enum TemplateType {
  Integration = 'integration',
  Custom = 'custom',
}

export type WizardMode = 'create' | 'update';

export interface PipelineDraft {
  id?: string;
  name: string;
  contents: string;
  /** Quoted wire-form matchers. */
  matchers: string[];
  enabled: boolean;
  configType: ConfigType;
  templateType: TemplateType;
  platform: Platform;
  templateId: string;
  metadata?: JsonObject;
  source?: PipelineSource;
}

export interface WizardState {
  mode: WizardMode;
  step: number;
  steps: WizardSteps;
  data: PipelineDraft;
  /** The configuration passed "Run test" and has not changed since. */
  tested: boolean;
  /** Live syntax problems reported by ValidatePipeline. */
  syntaxErrors: EditorAnnotation[];
  /** Template last loaded into the editor; going Back keeps edits unless a different one is picked. */
  loadedTemplateId?: string;
}

export const emptyDraft = (): PipelineDraft => ({
  name: '',
  contents: '',
  matchers: [],
  enabled: false,
  configType: ConfigType.ALLOY,
  templateType: TemplateType.Integration,
  platform: Platform.Linux,
  templateId: '',
  metadata: {},
});

export function initialCreateState(): WizardState {
  return {
    mode: 'create',
    step: SELECT_CONFIGURATION,
    steps: newConfigurationSteps(),
    data: emptyDraft(),
    tested: false,
    syntaxErrors: [],
  };
}

/** State for editing (or duplicating) an existing pipeline: starts on the define step, already tested. */
export function initialEditState(mode: WizardMode, data: PipelineDraft): WizardState {
  const steps = editConfigurationSteps();
  if (mode === 'create') {
    // Duplicates skip template selection but are still new pipelines.
    steps[DEFINE_CONFIGURATION].name = 'Write the pipeline';
  }
  steps[DEFINE_CONFIGURATION].done = true;
  steps[MATCH_TO_COLLECTORS].enabled = true;
  steps[MATCH_TO_COLLECTORS].done = data.matchers.length > 0;
  return { mode, step: DEFINE_CONFIGURATION, steps, data, tested: true, syntaxErrors: [] };
}

export type WizardAction =
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'setStep'; step: number }
  | { type: 'setConfigType'; configType: ConfigType }
  | { type: 'setTemplateType'; templateType: TemplateType }
  | { type: 'setPlatform'; platform: Platform }
  | { type: 'setTemplate'; templateId: string }
  | { type: 'setName'; name: string }
  | { type: 'setContents'; contents: string }
  | { type: 'setSyntaxErrors'; errors: EditorAnnotation[] }
  | { type: 'setTested' }
  | { type: 'setMatchers'; matchers: string[] }
  | { type: 'setEnabled'; enabled: boolean };

function withStep(steps: WizardSteps, index: number, patch: Partial<WizardStep>): WizardSteps {
  return { ...steps, [index]: { ...steps[index], ...patch } };
}

function selectionDone(data: PipelineDraft): boolean {
  return data.templateType === TemplateType.Custom || !!data.templateId;
}

/** Marks the define step as needing a new test after any change of name or contents. */
function untest(state: WizardState): Pick<WizardState, 'tested' | 'steps'> {
  let steps = withStep(state.steps, DEFINE_CONFIGURATION, { done: false });
  steps = withStep(steps, MATCH_TO_COLLECTORS, { enabled: false });
  return { tested: false, steps };
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case 'next': {
      const next = state.step + 1;
      if (!state.steps[next]) {
        return state;
      }
      return { ...state, step: next, steps: withStep(state.steps, next, { enabled: true }) };
    }
    case 'prev': {
      const prev = state.step - 1;
      if (!state.steps[prev]?.visible) {
        return state;
      }
      return { ...state, step: prev };
    }
    case 'setStep':
      return state.steps[action.step]?.enabled && state.steps[action.step]?.visible
        ? { ...state, step: action.step }
        : state;
    case 'setConfigType': {
      if (state.data.configType === action.configType) {
        return state;
      }
      // Template ids are per collector type, so the selection never carries over.
      const data = { ...state.data, configType: action.configType, templateId: '' };
      if (state.loadedTemplateId) {
        data.contents = '';
      }
      const done = selectionDone(data);
      return {
        ...state,
        data,
        loadedTemplateId: undefined,
        steps: withStep(withStep(state.steps, SELECT_CONFIGURATION, { done }), DEFINE_CONFIGURATION, { enabled: done }),
      };
    }
    case 'setTemplateType': {
      const data = { ...state.data, templateType: action.templateType };
      let loadedTemplateId = state.loadedTemplateId;
      if (action.templateType === TemplateType.Custom && loadedTemplateId) {
        // Switching to a custom configuration starts from an empty editor.
        data.contents = '';
        data.templateId = '';
        if (data.name === getTemplate(loadedTemplateId)?.defaultName) {
          data.name = '';
        }
        loadedTemplateId = undefined;
      }
      const done = selectionDone(data);
      return {
        ...state,
        data,
        loadedTemplateId,
        ...untest(state),
        steps: withStep(withStep(untest(state).steps, SELECT_CONFIGURATION, { done }), DEFINE_CONFIGURATION, {
          enabled: done,
        }),
      };
    }
    case 'setPlatform': {
      const template = getTemplate(state.data.templateId);
      const keep = !!template && template.platforms.includes(action.platform);
      const data = { ...state.data, platform: action.platform, templateId: keep ? state.data.templateId : '' };
      const done = selectionDone(data);
      return {
        ...state,
        data,
        steps: withStep(withStep(state.steps, SELECT_CONFIGURATION, { done }), DEFINE_CONFIGURATION, { enabled: done }),
      };
    }
    case 'setTemplate': {
      const template = getTemplate(action.templateId);
      if (!template || state.loadedTemplateId === action.templateId) {
        const done = selectionDone({ ...state.data, templateId: action.templateId });
        return {
          ...state,
          data: { ...state.data, templateId: action.templateId },
          steps: withStep(withStep(state.steps, SELECT_CONFIGURATION, { done }), DEFINE_CONFIGURATION, {
            enabled: done,
          }),
        };
      }
      const previousDefault = getTemplate(state.loadedTemplateId)?.defaultName;
      const keepName = !!state.data.name && state.data.name !== previousDefault;
      const data = {
        ...state.data,
        templateId: template.id,
        contents: template.contents,
        name: keepName ? state.data.name : template.defaultName,
      };
      const u = untest(state);
      return {
        ...state,
        data,
        loadedTemplateId: template.id,
        tested: u.tested,
        syntaxErrors: [],
        steps: withStep(withStep(u.steps, SELECT_CONFIGURATION, { done: true }), DEFINE_CONFIGURATION, {
          enabled: true,
        }),
      };
    }
    case 'setName':
      return { ...state, data: { ...state.data, name: action.name }, ...untest(state) };
    case 'setContents':
      if (action.contents === state.data.contents) {
        return state;
      }
      return { ...state, data: { ...state.data, contents: action.contents }, ...untest(state) };
    case 'setSyntaxErrors': {
      const hasErrors = action.errors.length > 0;
      return {
        ...state,
        syntaxErrors: action.errors,
        ...(hasErrors ? untest(state) : {}),
      };
    }
    case 'setTested': {
      let steps = withStep(state.steps, DEFINE_CONFIGURATION, { done: true });
      steps = withStep(steps, MATCH_TO_COLLECTORS, { enabled: true });
      return { ...state, tested: true, syntaxErrors: [], steps };
    }
    case 'setMatchers':
      return {
        ...state,
        data: { ...state.data, matchers: action.matchers },
        steps: withStep(state.steps, MATCH_TO_COLLECTORS, { done: action.matchers.length > 0 }),
      };
    case 'setEnabled':
      return { ...state, data: { ...state.data, enabled: action.enabled } };
    default:
      return state;
  }
}

export interface WizardContextValue {
  state: WizardState;
  dispatch: Dispatch<WizardAction>;
}

export const WizardContext = createContext<WizardContextValue | null>(null);

export function useWizard(): WizardContextValue {
  const ctx = useContext(WizardContext);
  if (!ctx) {
    throw new Error('useWizard was called outside of a ConfigurationWizard');
  }
  return ctx;
}

/** Wizard draft for an existing pipeline (edit) or a copy of it (duplicate). */
export function draftFromPipeline(
  pipeline: {
    id?: string;
    name: string;
    contents: string;
    matchers: string[];
    enabled?: boolean;
    configType: ConfigType;
    metadata?: JsonObject;
    source?: PipelineSource;
  },
  mode: WizardMode
): PipelineDraft {
  return {
    ...emptyDraft(),
    id: mode === 'update' ? pipeline.id : undefined,
    name: mode === 'update' ? pipeline.name : `${pipeline.name}_copy`,
    contents: pipeline.contents,
    matchers: pipeline.matchers,
    // Copies start inactive until the user activates them.
    enabled: mode === 'update' ? !!pipeline.enabled : false,
    configType: pipeline.configType || ConfigType.ALLOY,
    templateType: TemplateType.Custom,
    metadata: pipeline.metadata ?? {},
    // A copy is a regular user-owned pipeline.
    source: mode === 'update' ? pipeline.source : undefined,
  };
}
