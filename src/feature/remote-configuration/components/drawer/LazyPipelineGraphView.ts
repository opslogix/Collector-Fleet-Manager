import { lazy } from 'react';

/** The graph pulls in React Flow, so it is loaded only when a drawer tab shows it. */
export const LazyPipelineGraphView = lazy(() => import('./PipelineGraphView'));
