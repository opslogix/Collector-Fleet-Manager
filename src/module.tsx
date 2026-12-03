import React, { lazy, Suspense } from 'react';

import { AppPlugin } from '@grafana/data';
import { LoadingPlaceholder } from '@grafana/ui';

import type { AppConfigProps } from './feature/config/AppConfig';
import { AppJSONData } from './feature/common/types';

const App = lazy(() => import('./feature/app/App'));
const LazyAppConfig = lazy(() => import('./feature/config/AppConfig'));

const AppConfig = (props: AppConfigProps) => (
  <Suspense fallback={<LoadingPlaceholder text="" />}>
    <LazyAppConfig {...props} />
  </Suspense>
);

export const plugin = new AppPlugin<AppJSONData>().setRootPage(App).addConfigPage({
  title: 'Configuration',
  icon: 'cog',
  body: AppConfig,
  id: 'configuration',
});
