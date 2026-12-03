import { ConfigType } from '../../../../../gen/pipeline/v2/pipeline_pb';
import { getTemplate } from '../../../templates/catalog';
import {
  DEFINE_CONFIGURATION,
  draftFromPipeline,
  initialCreateState,
  initialEditState,
  MATCH_TO_COLLECTORS,
  SELECT_CONFIGURATION,
  TemplateType,
  wizardReducer,
  WizardAction,
  WizardState,
} from '../wizardState';

const run = (state: WizardState, ...actions: WizardAction[]) => actions.reduce(wizardReducer, state);

describe('wizardReducer', () => {
  it('loads a template into the editor and enables the next step', () => {
    const s = run(initialCreateState(), { type: 'setTemplate', templateId: 'linux-node' });
    expect(s.data.contents).toBe(getTemplate('linux-node')!.contents);
    expect(s.data.name).toBe('linux_node_metrics');
    expect(s.steps[SELECT_CONFIGURATION].done).toBe(true);
    expect(s.steps[DEFINE_CONFIGURATION].enabled).toBe(true);
  });

  it('keeps a user-typed name when switching templates', () => {
    const s = run(
      initialCreateState(),
      { type: 'setTemplate', templateId: 'linux-node' },
      { type: 'setName', name: 'my_pipeline' },
      { type: 'setTemplate', templateId: 'alloy-self-monitoring' }
    );
    expect(s.data.name).toBe('my_pipeline');
    expect(s.data.contents).toBe(getTemplate('alloy-self-monitoring')!.contents);
  });

  it('does not reload the same template over edits', () => {
    const s = run(
      initialCreateState(),
      { type: 'setTemplate', templateId: 'redis' },
      { type: 'setContents', contents: 'edited' },
      { type: 'setTemplate', templateId: 'redis' }
    );
    expect(s.data.contents).toBe('edited');
  });

  it('switching to a custom configuration clears template contents', () => {
    const s = run(
      initialCreateState(),
      { type: 'setTemplate', templateId: 'redis' },
      { type: 'setTemplateType', templateType: TemplateType.Custom }
    );
    expect(s.data.contents).toBe('');
    expect(s.data.name).toBe('');
    expect(s.steps[SELECT_CONFIGURATION].done).toBe(true);
  });

  it('changing the collector type resets the template selection', () => {
    const s = run(
      initialCreateState(),
      { type: 'setTemplate', templateId: 'redis' },
      { type: 'setConfigType', configType: ConfigType.OTEL }
    );
    expect(s.data.templateId).toBe('');
    expect(s.steps[SELECT_CONFIGURATION].done).toBe(false);
  });

  it('requires a new test after edits and unlocks matching after a test', () => {
    let s = run(
      initialCreateState(),
      { type: 'setTemplate', templateId: 'redis' },
      { type: 'next' },
      { type: 'setTested' }
    );
    expect(s.tested).toBe(true);
    expect(s.steps[MATCH_TO_COLLECTORS].enabled).toBe(true);
    s = run(s, { type: 'setContents', contents: 'x' });
    expect(s.tested).toBe(false);
    expect(s.steps[DEFINE_CONFIGURATION].done).toBe(false);
    expect(s.steps[MATCH_TO_COLLECTORS].enabled).toBe(false);
    s = run(
      s,
      { type: 'setTested' },
      { type: 'setSyntaxErrors', errors: [{ line: 1, column: 1, message: 'x', severity: 'error' }] }
    );
    expect(s.tested).toBe(false);
  });

  it('marks the matching step done when matchers are set', () => {
    const s = run(initialCreateState(), { type: 'setMatchers', matchers: ['a="b"'] });
    expect(s.steps[MATCH_TO_COLLECTORS].done).toBe(true);
  });

  it('seeds edit and duplicate states from a pipeline', () => {
    const pipeline = {
      id: '7',
      name: 'p',
      contents: 'c',
      matchers: ['a="b"'],
      enabled: true,
      configType: ConfigType.ALLOY,
      source: undefined,
    };
    const edit = initialEditState('update', draftFromPipeline(pipeline, 'update'));
    expect(edit.step).toBe(DEFINE_CONFIGURATION);
    expect(edit.tested).toBe(true);
    expect(edit.steps[SELECT_CONFIGURATION].visible).toBe(false);
    expect(edit.data).toMatchObject({ id: '7', name: 'p', enabled: true });
    const copy = initialEditState('create', draftFromPipeline(pipeline, 'create'));
    expect(copy.data).toMatchObject({ id: undefined, name: 'p_copy', enabled: false });
    expect(copy.steps[DEFINE_CONFIGURATION].name).toBe('Write the pipeline');
    // Back is not offered from the first visible step.
    expect(run(copy, { type: 'prev' }).step).toBe(DEFINE_CONFIGURATION);
  });
});
