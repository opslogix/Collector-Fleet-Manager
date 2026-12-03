import React from 'react';

import { SceneComponentProps, SceneObjectBase, SceneObjectState, sceneGraph, TextBoxVariable } from '@grafana/scenes';
import { FilterInput } from '@grafana/ui';

interface SceneSearchInputState extends SceneObjectState {
  variableName: string;
  placeholder?: string;
}

/** A search box bound to a (hidden) TextBoxVariable, used as the logs line filter. */
export class SceneSearchInput extends SceneObjectBase<SceneSearchInputState> {
  static Component = SceneSearchInputRenderer;
}

function SceneSearchInputRenderer({ model }: SceneComponentProps<SceneSearchInput>) {
  const { variableName, placeholder } = model.useState();
  const variable = sceneGraph.lookupVariable(variableName, model);
  if (!(variable instanceof TextBoxVariable)) {
    return null;
  }
  return <BoundInput variable={variable} placeholder={placeholder} />;
}

function BoundInput({ variable, placeholder }: { variable: TextBoxVariable; placeholder?: string }) {
  const { value } = variable.useState();
  return (
    <FilterInput
      aria-label="Filter log lines"
      value={String(value ?? '')}
      onChange={(next) => variable.setValue(next)}
      placeholder={placeholder ?? 'Search logs…'}
      escapeRegex={false}
      width={40}
    />
  );
}
