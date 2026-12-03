import { css } from '@emotion/css';
import React, { useEffect, useMemo, useRef, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Field, Input, Label, LoadingPlaceholder, TextLink, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { fleetClient } from '../../../../api/transport';
import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { ConfigType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { getTemplate } from '../../templates/catalog';
import { validatePipelineName } from '../../utils/matchers';
import { describeWriteError, EditorAnnotation, parseErrorAnnotations } from '../../utils/pipelines';
import { ConfigEditor } from '../editor/ConfigEditor';
import { diagnosticToAnnotation, draftToPipeline, writePipeline } from './payload';
import { TestResults, TestResultsAlert } from './TestResultsAlert';
import { TemplateType, useWizard } from './wizardState';

const LIVE_VALIDATION_DEBOUNCE_MS = 700;
const NO_ANNOTATIONS: EditorAnnotation[] = [];
const OTEL_NOT_CHECKED =
  'YAML for the OpenTelemetry Collector is sent to collectors unchanged, so it is not syntax-checked here.';

export function DefineConfiguration({ readOnly }: { readOnly: boolean }) {
  const styles = useStyles2(getStyles);
  const { state, dispatch } = useWizard();
  const { data, tested, syntaxErrors, mode } = state;
  const isAlloy = data.configType !== ConfigType.OTEL;
  const canWrite = canWritePipelines();
  const [nameTouched, setNameTouched] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  // Results describe one version of the name and contents; they are hidden once either changes.
  const [testRun, setTestRun] = useState<{ key: string; results: TestResults; annotations: EditorAnnotation[] } | null>(
    null
  );
  const versionKey = `${data.name}\u0000${data.contents}`;
  const results = testRun?.key === versionKey ? testRun.results : null;
  const writeAnnotations = testRun?.key === versionKey ? testRun.annotations : NO_ANNOTATIONS;
  const nameError = validatePipelineName(data.name.trim());
  const generation = useRef(0);

  // Live syntax validation (debounced) against the server's Alloy parser.
  useEffect(() => {
    const gen = ++generation.current;
    const skip = !isAlloy || !data.contents.trim();
    const timer = setTimeout(
      async () => {
        if (skip) {
          dispatch({ type: 'setSyntaxErrors', errors: [] });
          return;
        }
        try {
          const res = await fleetClient.checkPipeline({ contents: data.contents, configType: data.configType });
          if (gen !== generation.current) {
            return;
          }
          const errors = res.diagnostics.map(diagnosticToAnnotation).filter((a): a is EditorAnnotation => !!a);
          dispatch({ type: 'setSyntaxErrors', errors });
        } catch {
          // Live validation is best effort; the Test button reports errors explicitly.
        }
      },
      skip ? 0 : LIVE_VALIDATION_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [data.contents, data.configType, isAlloy, dispatch]);

  const onTest = async () => {
    setNameTouched(true);
    setIsTesting(true);
    setTestRun(null);
    const key = versionKey;
    const gen = ++generation.current;
    const pipeline = draftToPipeline(data, mode);
    const syntax: EditorAnnotation[] = [];
    const validationErrors: string[] = [];
    try {
      const res = await fleetClient.checkPipeline({
        contents: pipeline.contents,
        configType: pipeline.configType,
        name: pipeline.name,
        matchers: pipeline.matchers,
      });
      for (const e of res.diagnostics) {
        const a = diagnosticToAnnotation(e);
        if (a) {
          syntax.push(a);
        } else {
          validationErrors.push(e.message);
        }
      }
    } catch (e) {
      validationErrors.push(errorMessage(e));
    }
    let annotations: EditorAnnotation[] = [];
    if (syntax.length === 0 && validationErrors.length === 0) {
      try {
        await writePipeline(data, mode, true);
      } catch (e) {
        const message = errorMessage(e);
        annotations = parseErrorAnnotations(message);
        validationErrors.push(describeWriteError(e) ?? message);
      }
    }
    if (gen !== generation.current) {
      setIsTesting(false);
      return;
    }
    const unique = Array.from(new Set(validationErrors));
    setTestRun({
      key,
      results: {
        syntaxErrors: syntax.length,
        syntaxSkippedReason: isAlloy ? undefined : OTEL_NOT_CHECKED,
        validationErrors: unique,
      },
      annotations,
    });
    if (syntax.length > 0) {
      dispatch({ type: 'setSyntaxErrors', errors: syntax });
    } else if (unique.length === 0) {
      dispatch({ type: 'setTested' });
    }
    setIsTesting(false);
  };

  const template = data.templateType === TemplateType.Integration ? getTemplate(data.templateId) : undefined;
  const docLink =
    template?.docsUrl ??
    (isAlloy
      ? 'https://grafana.com/docs/alloy/latest/reference/'
      : 'https://opentelemetry.io/docs/collector/configuration/');
  const annotations = useMemo(() => [...syntaxErrors, ...writeAnnotations], [syntaxErrors, writeAnnotations]);
  const editable = !readOnly && canWrite;

  return (
    <div className={styles.container}>
      <h3 className={styles.legend}>{mode === 'update' ? 'Edit the pipeline' : 'Write the pipeline'}</h3>
      <p>
        Give the pipeline a name and enter its {isAlloy ? 'Alloy' : 'OpenTelemetry Collector'} configuration. The{' '}
        <TextLink href={docLink} external>
          documentation
        </TextLink>{' '}
        explains the available components.
      </p>
      <Field
        label="Name"
        required
        invalid={nameTouched && !!nameError}
        error={nameTouched ? nameError : undefined}
        className={styles.name}
      >
        <Input
          name="name"
          value={data.name}
          disabled={!editable}
          title={!canWrite ? PIPELINE_WRITE_DENIED_TEXT : undefined}
          onChange={(e) => {
            setNameTouched(true);
            dispatch({ type: 'setName', name: e.currentTarget.value });
          }}
          onBlur={() => setNameTouched(true)}
        />
      </Field>
      <Label>
        Pipeline configuration<span className={styles.required}>&nbsp;*</span>
      </Label>
      <div className={styles.editorSurface}>
        <ConfigEditor
          value={data.contents}
          onChange={editable ? (contents) => dispatch({ type: 'setContents', contents }) : undefined}
          readOnly={!editable}
          configType={data.configType}
          annotations={annotations}
          height="max(320px, calc(100vh - 640px))"
        />
      </div>
      {syntaxErrors.length > 0 && !results && (
        <div className={styles.syntaxSummary} role="status">
          {syntaxErrors.length} syntax {syntaxErrors.length === 1 ? 'error' : 'errors'}: line {syntaxErrors[0].line}:{' '}
          {syntaxErrors[0].message}
        </div>
      )}
      <div className={styles.buttons}>
        <Button
          onClick={onTest}
          variant={tested ? 'secondary' : 'primary'}
          disabled={isTesting || !editable || !data.contents.trim()}
          tooltip={!canWrite ? PIPELINE_WRITE_DENIED_TEXT : undefined}
        >
          Run test
        </Button>
      </div>
      <div className={styles.results} aria-live="polite">
        {isTesting && <LoadingPlaceholder text="Running checks..." />}
        {!isTesting && results && <TestResultsAlert results={results} />}
      </div>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  container: css({
    display: 'flex',
    flexDirection: 'column',
    paddingBottom: theme.spacing(2),
  }),
  legend: css({
    marginBottom: theme.spacing(1),
  }),
  name: css({
    maxWidth: 600,
  }),
  required: css({
    color: theme.colors.error.text,
  }),
  editorSurface: css({
    padding: theme.spacing(2),
    background: theme.colors.background.secondary,
    borderRadius: theme.shape.radius.default,
  }),
  syntaxSummary: css({
    marginTop: theme.spacing(1),
    color: theme.colors.error.text,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  buttons: css({
    display: 'flex',
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(2),
  }),
  results: css({
    minHeight: 100,
  }),
});
