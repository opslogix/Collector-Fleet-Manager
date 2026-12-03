import React from 'react';

import { SceneComponentProps, SceneObjectBase, SceneObjectState } from '@grafana/scenes';
import { Text } from '@grafana/ui';

interface TitleSceneState extends SceneObjectState {
  title: string;
}

export class TitleScene extends SceneObjectBase<TitleSceneState> {
  static Component = ({ model }: SceneComponentProps<TitleScene>) => {
    const { title } = model.useState();
    return <Text element="h3">{title}</Text>;
  };
}
