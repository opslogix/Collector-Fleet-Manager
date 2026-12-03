import { css } from '@emotion/css';
import React from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import { RadioButtonGroup, useStyles2 } from '@grafana/ui';

import { PIPELINES_HISTORY_URL, REMOTE_CONFIGURATION_URL } from '../../../constants';
import { PipelinesHistoryView } from '../components/history/PipelinesHistoryView';
import { PipelineListView } from '../components/list/PipelineListView';
import { filterParam, pipelineActiveSearchParam } from '../utils/pipelines';

enum ViewType {
  RemoteConfiguration = 'remote-configuration',
  PipelinesHistory = 'pipelines-history',
}

const VIEW_OPTIONS = [
  { label: 'Remote configuration', value: ViewType.RemoteConfiguration },
  { label: 'Pipelines history', value: ViewType.PipelinesHistory },
];

function getTexts(view: ViewType, filtered: boolean) {
  if (view === ViewType.RemoteConfiguration) {
    return {
      header: 'Configuration pipelines',
      subheader:
        'Every pipeline you have defined appears below. Add a pipeline, change one, or decide which collectors receive it.',
    };
  }
  return filtered
    ? { header: 'Pipeline History', subheader: 'Each change recorded for the selected pipeline, newest first.' }
    : { header: 'Pipelines History', subheader: 'Each change recorded across every pipeline, newest first.' };
}

/**
 * "Remote configuration" tab. The same component renders the "Pipelines history" view, selected by
 * the route (`.../pipelines-history`).
 */
const RemoteConfigurationHome = () => {
  const styles = useStyles2(getStyles);
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const view = /\/pipelines-history\/?$/.test(pathname) ? ViewType.PipelinesHistory : ViewType.RemoteConfiguration;
  const { header, subheader } = getTexts(view, !!params.get(filterParam));

  const onToggle = (next: ViewType) => {
    // Keep the search filters across views but drop the drawer deep-link params.
    const nextParams = new URLSearchParams();
    for (const key of [filterParam, pipelineActiveSearchParam]) {
      const value = params.get(key);
      if (value) {
        nextParams.set(key, value);
      }
    }
    const base = next === ViewType.PipelinesHistory ? PIPELINES_HISTORY_URL : REMOTE_CONFIGURATION_URL;
    const query = nextParams.toString();
    locationService.push(query ? `${base}?${query}` : base);
  };

  return (
    <div data-testid="remote-configuration-page">
      <div className={styles.header}>
        <h3 className={styles.title}>{header}</h3>
        <RadioButtonGroup options={VIEW_OPTIONS} value={view} onChange={onToggle} />
      </div>
      <p>{subheader}</p>
      {view === ViewType.RemoteConfiguration ? <PipelineListView /> : <PipelinesHistoryView />}
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  header: css({
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(2),
    marginBottom: theme.spacing(2),
  }),
  title: css({
    margin: 0,
  }),
});

export default RemoteConfigurationHome;
