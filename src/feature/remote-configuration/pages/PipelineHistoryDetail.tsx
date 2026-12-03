import { css } from '@emotion/css';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { locationService, PluginPage } from '@grafana/runtime';
import {
  Alert,
  Button,
  Combobox,
  ComboboxOption,
  EmptyState,
  LoadingPlaceholder,
  RadioButtonGroup,
  Tooltip,
  useStyles2,
} from '@grafana/ui';

import { REMOTE_CONFIGURATION_URL } from '../../../constants';
import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../common/utils/permissions';
import { ConfigType, PipelineRevision_Operation } from '../../../gen/pipeline/v2/pipeline_pb';
import { usePipeline, usePipelineRevisions } from '../api/hooks';
import { DiffView } from '../components/history/DiffView';
import { RestoreModal } from '../components/history/RestoreModal';
import { buildRevisionOptions, isPipelineDeleted, RevisionOption } from '../components/history/revisionOptions';
import { StatsDisplay } from '../components/history/StatsDisplay';
import { ConfigEditor } from '../components/editor/ConfigEditor';
import { CopyButton } from '../components/shared/CopyButton';
import { ErrorAlert } from '../components/shared/ErrorAlert';
import { MatcherBadges } from '../components/shared/MatcherBadges';
import {
  buildPipelineDrawerUrl,
  buildPipelinesHistoryUrl,
  filterParam,
  fromParam,
  getSourceLabel,
  isPipelineSourceReadOnly,
  managedSourceBannerText,
  NavigationOrigin,
  pipelineIdParam,
  revisionIdParam,
} from '../utils/pipelines';
import { remoteConfigurationPageNav } from './pageNav';

enum ViewType {
  Single = 'single-configuration',
  Split = 'compare-configurations',
  Diff = 'diff',
}

const VIEW_OPTIONS = [
  { label: 'Single', value: ViewType.Single },
  { label: 'Split', value: ViewType.Split },
  { label: 'Diff', value: ViewType.Diff },
];

const EDITOR_HEIGHT = 'max(360px, calc(100vh - 460px))';

function PipelineHistoryDetail() {
  const styles = useStyles2(getStyles);
  const [params, setParams] = useSearchParams();
  const pipelineId = params.get(pipelineIdParam) ?? '';
  const filter = params.get(filterParam);
  const fromDrawer = params.get(fromParam) === NavigationOrigin.Drawer;
  const [view, setView] = useState(ViewType.Single);
  const [rightValue, setRightValue] = useState<string>();
  const [restoreOption, setRestoreOption] = useState<RevisionOption>();

  const revisionsQuery = usePipelineRevisions(pipelineId || undefined);
  const { data: livePipeline } = usePipeline(pipelineId || undefined);
  const options = useMemo(() => buildRevisionOptions(revisionsQuery.data ?? []), [revisionsQuery.data]);
  const deleted = isPipelineDeleted(options);
  const comboOptions = useMemo<Array<ComboboxOption<string>>>(
    () => options.map((o) => ({ value: o.value, label: o.label, description: o.description })),
    [options]
  );

  const left = options.find((o) => o.value === params.get(revisionIdParam)) ?? options[0];
  const right =
    options.find((o) => o.value === rightValue) ?? options.find((o) => o.value !== left?.value) ?? options[0];

  const configType = left?.revision.snapshot?.configType ?? livePipeline?.configType ?? ConfigType.ALLOY;
  const sourceLabel = getSourceLabel(livePipeline);
  const managed = isPipelineSourceReadOnly(livePipeline);
  const canWrite = canWritePipelines();
  const pipelineName = livePipeline?.name ?? options[0]?.revision.snapshot?.name;

  const onLeftChange = (option: ComboboxOption<string> | null) => {
    if (option) {
      setParams(
        (p) => {
          p.set(revisionIdParam, option.value);
          return p;
        },
        { replace: true }
      );
    }
  };

  const restoreButton = (option: RevisionOption | undefined) => {
    const reason = !canWrite
      ? PIPELINE_WRITE_DENIED_TEXT
      : managed && sourceLabel
        ? `${sourceLabel} owns this pipeline, so roll it back there.`
        : option?.isLive
          ? 'You are already looking at the current version.'
          : option?.revision.operation === PipelineRevision_Operation.DELETE
            ? 'This entry marks when the pipeline was removed. Pick an older revision to bring back.'
            : undefined;
    const button = (
      <Button
        variant="secondary"
        icon="history-alt"
        disabled={!option || !!reason}
        onClick={() => setRestoreOption(option)}
      >
        Restore
      </Button>
    );
    return reason ? (
      <Tooltip content={reason}>
        <span>{button}</span>
      </Tooltip>
    ) : (
      button
    );
  };

  const panelHeader = (option: RevisionOption | undefined, onChange: (o: ComboboxOption<string> | null) => void) => (
    <div className={styles.panelHeader}>
      {option && <StatsDisplay revision={option.revision} />}
      <div className={styles.controls}>
        <div className={styles.combobox}>
          <Combobox
            aria-label="Choose a revision"
            placeholder="Choose a revision"
            options={comboOptions}
            value={option?.value ?? null}
            onChange={onChange}
          />
        </div>
        {restoreButton(option)}
      </div>
    </div>
  );

  const editor = (option: RevisionOption | undefined) => {
    const contents = option?.revision.snapshot?.contents ?? '';
    return (
      <div className={styles.editorWrapper}>
        {contents && <CopyButton text={contents} />}
        <ConfigEditor value={contents} configType={configType} readOnly height={EDITOR_HEIGHT} />
      </div>
    );
  };

  const viewToggle = <RadioButtonGroup options={VIEW_OPTIONS} value={view} onChange={setView} />;

  let content: React.ReactNode;
  if (!pipelineId) {
    content = <Alert severity="error" title="Pick a pipeline first" />;
  } else if (revisionsQuery.isLoading) {
    content = <LoadingPlaceholder text="Fetching revisions" />;
  } else if (revisionsQuery.error) {
    content = <ErrorAlert error={revisionsQuery.error} title="Could not load the revision history" />;
  } else if (options.length === 0) {
    content = (
      <EmptyState variant="not-found" message="No pipeline history" hideImage>
        Nothing has been recorded for this pipeline yet.
      </EmptyState>
    );
  } else if (view === ViewType.Single) {
    content = (
      <>
        {panelHeader(left, onLeftChange)}
        <div className={styles.toggleRow}>{viewToggle}</div>
        {editor(left)}
      </>
    );
  } else {
    const nameChanged = left?.revision.snapshot?.name !== right?.revision.snapshot?.name;
    const leftMatchers = left?.revision.snapshot?.matchers ?? [];
    const rightMatchers = right?.revision.snapshot?.matchers ?? [];
    const matchersChanged = leftMatchers.join('\n') !== rightMatchers.join('\n');
    const enabledChanged = !!left?.revision.snapshot?.enabled !== !!right?.revision.snapshot?.enabled;
    content = (
      <>
        <div className={styles.split}>
          <div className={styles.panel}>{panelHeader(left, onLeftChange)}</div>
          <div className={styles.panel}>{panelHeader(right, (o) => o && setRightValue(o.value))}</div>
        </div>
        <div className={styles.toggleRow}>{viewToggle}</div>
        {view === ViewType.Split ? (
          <div className={styles.split}>
            <div className={styles.panel}>{editor(left)}</div>
            <div className={styles.panel}>{editor(right)}</div>
          </div>
        ) : (
          <>
            {(nameChanged || matchersChanged || enabledChanged) && (
              <div className={styles.changes}>
                {nameChanged && (
                  <div>
                    <strong>Name:</strong> {left?.revision.snapshot?.name} → {right?.revision.snapshot?.name}
                  </div>
                )}
                {enabledChanged && (
                  <div>
                    <strong>Active:</strong> {left?.revision.snapshot?.enabled ? 'yes' : 'no'} →{' '}
                    {right?.revision.snapshot?.enabled ? 'yes' : 'no'}
                  </div>
                )}
                {matchersChanged && (
                  <div className={styles.matcherChange}>
                    <strong>Matching attributes:</strong>
                    <MatcherBadges matchers={leftMatchers} emptyText={<i>none</i>} />
                    <span>→</span>
                    <MatcherBadges matchers={rightMatchers} emptyText={<i>none</i>} />
                  </div>
                )}
              </div>
            )}
            <DiffView
              oldText={left?.revision.snapshot?.contents ?? ''}
              newText={right?.revision.snapshot?.contents ?? ''}
              oldTitle={left?.label ?? ''}
              newTitle={right?.label ?? ''}
            />
          </>
        )}
      </>
    );
  }

  return (
    <PluginPage pageNav={remoteConfigurationPageNav('Compare revisions', buildPipelinesHistoryUrl(filter))}>
      <div className={styles.page} data-testid="pipeline-history-detail-page">
        <div className={styles.backButtons}>
          {fromDrawer && pipelineName && !deleted && (
            <Button variant="secondary" onClick={() => locationService.push(buildPipelineDrawerUrl(pipelineName))}>
              ← Return to the pipeline
            </Button>
          )}
          <Button variant="secondary" onClick={() => locationService.push(buildPipelinesHistoryUrl(filter))}>
            ← Return to history
          </Button>
        </div>
        {pipelineName && (
          <h3 className={styles.title}>
            {pipelineName}
            {deleted && <span className={styles.deleted}> (deleted)</span>}
          </h3>
        )}
        {managed && sourceLabel && <Alert severity="info" title={managedSourceBannerText(sourceLabel)} />}
        {content}
      </div>
      {restoreOption && (
        <RestoreModal
          revision={restoreOption.revision}
          livePipeline={deleted ? undefined : livePipeline}
          liveRevisionId={options.find((o) => o.isLive)?.value}
          onClose={() => setRestoreOption(undefined)}
          onRestored={(name) => {
            setRestoreOption(undefined);
            locationService.push(name ? buildPipelineDrawerUrl(name) : REMOTE_CONFIGURATION_URL);
          }}
        />
      )}
    </PluginPage>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  page: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
  }),
  backButtons: css({
    display: 'flex',
    gap: theme.spacing(1),
  }),
  title: css({
    margin: theme.spacing(1, 0, 0),
  }),
  deleted: css({
    color: theme.colors.error.text,
  }),
  panelHeader: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
    minWidth: 0,
  }),
  controls: css({
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(1),
  }),
  combobox: css({
    width: 380,
    maxWidth: '100%',
  }),
  toggleRow: css({
    display: 'flex',
    justifyContent: 'flex-end',
  }),
  split: css({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
    gap: theme.spacing(2),
  }),
  panel: css({
    minWidth: 0,
  }),
  editorWrapper: css({
    position: 'relative',
  }),
  changes: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(0.5),
    padding: theme.spacing(1, 2),
    border: `1px solid ${theme.colors.border.weak}`,
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
  }),
  matcherChange: css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
  }),
});

export default PipelineHistoryDetail;
