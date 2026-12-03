import { css, cx } from '@emotion/css';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { CodeEditor, Monaco, MonacoEditor, monacoTypes, useStyles2 } from '@grafana/ui';

import { ConfigType } from '../../../../gen/pipeline/v2/pipeline_pb';
import { EditorAnnotation } from '../../utils/pipelines';
import { ALLOY_LANGUAGE_ID, registerAlloyLanguage } from './alloyLanguage';

const MARKER_OWNER = 'fleet-pipeline-validation';

export interface ConfigEditorProps {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  configType?: ConfigType;
  /** CSS height of the editor. */
  height?: string | number;
  /** Validation problems shown as Monaco markers. */
  annotations?: EditorAnnotation[];
  /** 1-based line to reveal and highlight. */
  scrollToLine?: number;
  /** Monotonic counter that forces a re-scroll to the same line. */
  scrollTrigger?: number;
  ariaLabel?: string;
  className?: string;
}

export function ConfigEditor({
  value,
  onChange,
  readOnly = false,
  configType = ConfigType.ALLOY,
  height = 400,
  annotations,
  scrollToLine,
  scrollTrigger,
  ariaLabel = 'Pipeline source',
  className,
}: ConfigEditorProps) {
  const styles = useStyles2(getStyles);
  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decorationsRef = useRef<monacoTypes.editor.IEditorDecorationsCollection | null>(null);
  const [mounted, setMounted] = useState(false);

  const onBeforeEditorMount = useCallback((monaco: Monaco) => {
    registerAlloyLanguage(monaco);
  }, []);

  const onEditorDidMount = useCallback((editor: MonacoEditor, monaco: Monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    setMounted(true);
  }, []);

  // Validation markers.
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!mounted || !editor || !monaco || !model) {
      return;
    }
    const lineCount = model.getLineCount();
    const markers = (annotations ?? []).map((a) => {
      const line = Math.min(Math.max(1, a.line), lineCount);
      const column = Math.max(1, a.column);
      const endLine = a.endLine && a.endLine >= line ? Math.min(a.endLine, lineCount) : line;
      const endColumn =
        a.endColumn && (endLine > line || a.endColumn > column) ? a.endColumn : model.getLineMaxColumn(endLine);
      return {
        startLineNumber: line,
        startColumn: column,
        endLineNumber: endLine,
        endColumn,
        message: a.message,
        severity: a.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      };
    });
    monaco.editor.setModelMarkers(model, MARKER_OWNER, markers);
  }, [annotations, mounted, value]);

  // Jump to a line (graph node click).
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!mounted || !editor || !monaco || !scrollToLine) {
      return;
    }
    editor.revealLineNearTop(scrollToLine);
    editor.setPosition({ lineNumber: scrollToLine, column: 1 });
    if (!decorationsRef.current) {
      decorationsRef.current = editor.createDecorationsCollection();
    }
    decorationsRef.current.set([
      {
        range: new monaco.Range(scrollToLine, 1, scrollToLine, 1),
        options: { isWholeLine: true, className: styles.highlightLine },
      },
    ]);
  }, [scrollToLine, scrollTrigger, mounted, styles.highlightLine]);

  return (
    <div className={cx(styles.wrapper, className)} aria-label={ariaLabel} role="group">
      <CodeEditor
        value={value}
        language={configType === ConfigType.OTEL ? 'yaml' : ALLOY_LANGUAGE_ID}
        height={height}
        readOnly={readOnly}
        showLineNumbers
        showMiniMap={false}
        onChange={onChange}
        onBeforeEditorMount={onBeforeEditorMount}
        onEditorDidMount={onEditorDidMount}
        monacoOptions={{
          tabSize: 2,
          detectIndentation: false,
          scrollBeyondLastLine: false,
          wordWrap: 'off',
          renderValidationDecorations: 'on',
          fixedOverflowWidgets: true,
          readOnly,
        }}
      />
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css({
    width: '100%',
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    overflow: 'hidden',
  }),
  highlightLine: css({
    background: theme.colors.action.selected,
  }),
});
