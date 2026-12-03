import { css } from '@emotion/css';
import React, { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { Badge, Drawer, Stack, Tab, TabContent, TabsBar, useStyles2 } from '@grafana/ui';

import { canWritePipelines } from '../../../common/utils/permissions';
import { ConfigType, Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { buildPipelineGraph } from '../../utils/pipelineGraph';
import {
  buildDuplicateConfigurationUrl,
  buildUpdateConfigurationUrl,
  EXTERNALLY_MANAGED_DUPLICATE_DENIED_TEXT,
  isPipelineDuplicateDisabled,
  isPipelineSourceReadOnly,
  PipelineDrawerTabs,
  pipelineNameSearchParam,
  pipelineTabSearchParam,
} from '../../utils/pipelines';
import { ActionButton } from '../shared/ActionButton';
import { configTypeLabel } from '../shared/icons';
import { MatchedCollectorsTab } from './MatchedCollectorsTab';
import { PipelineConfigurationTab } from './PipelineConfigurationTab';
import { PipelineOverviewTab } from './PipelineOverviewTab';

interface Props {
  pipeline: Pipeline;
  onEdit: (pipeline: Pipeline) => void;
  onDuplicate: (pipeline: Pipeline) => void;
}

const TABS: Array<{ id: PipelineDrawerTabs; label: string }> = [
  { id: PipelineDrawerTabs.Overview, label: 'Overview' },
  { id: PipelineDrawerTabs.Configuration, label: 'Configuration' },
  { id: PipelineDrawerTabs.MatchedCollectors, label: 'Matched collectors' },
];

export function PipelineDetailDrawer({ pipeline, onEdit, onDuplicate }: Props) {
  const styles = useStyles2(getStyles);
  const [params, setParams] = useSearchParams();
  const tabParam = params.get(pipelineTabSearchParam);
  const activeTab = TABS.some((t) => t.id === tabParam)
    ? (tabParam as PipelineDrawerTabs)
    : PipelineDrawerTabs.Overview;
  // Keep visited tabs mounted so switching back does not reload the editor or the collector list.
  const [visited, setVisited] = useState<Set<PipelineDrawerTabs>>(() => new Set([activeTab]));

  const canWrite = canWritePipelines();
  const readOnlySource = isPipelineSourceReadOnly(pipeline);
  const duplicateDisabled = isPipelineDuplicateDisabled(pipeline);

  const graph = useMemo(
    () => (pipeline.configType !== ConfigType.OTEL && pipeline.contents ? buildPipelineGraph(pipeline.contents) : null),
    [pipeline.configType, pipeline.contents]
  );

  const onClose = useCallback(() => {
    setParams((p) => {
      p.delete(pipelineNameSearchParam);
      p.delete(pipelineTabSearchParam);
      return p;
    });
  }, [setParams]);

  const onChangeTab = (tab: PipelineDrawerTabs) => {
    setVisited((prev) => new Set(prev).add(tab));
    setParams(
      (p) => {
        if (tab === PipelineDrawerTabs.Overview) {
          p.delete(pipelineTabSearchParam);
        } else {
          p.set(pipelineTabSearchParam, tab);
        }
        return p;
      },
      { replace: true }
    );
  };

  const subtitle = (
    <div className={styles.subtitle}>
      <Stack direction="row" gap={1} alignItems="center" justifyContent="space-between">
        <Stack direction="row" gap={1} alignItems="center">
          <Badge text={configTypeLabel(pipeline.configType)} color="darkgrey" />
          <Badge text={pipeline.enabled ? 'Active' : 'Inactive'} color={pipeline.enabled ? 'green' : 'red'} />
        </Stack>
        <Stack direction="row" gap={0.5}>
          {!readOnlySource && pipeline.id && (
            <ActionButton
              icon="edit"
              tooltip="Edit"
              ariaLabel="Edit pipeline"
              size="sm"
              fill="outline"
              allowed={canWrite}
              href={buildUpdateConfigurationUrl(pipeline.id)}
              onClick={() => onEdit(pipeline)}
            />
          )}
          {pipeline.id && (
            <ActionButton
              icon="copy"
              tooltip="Duplicate"
              ariaLabel="Duplicate pipeline"
              size="sm"
              fill="outline"
              allowed={canWrite}
              disabledReason={duplicateDisabled ? EXTERNALLY_MANAGED_DUPLICATE_DENIED_TEXT : undefined}
              href={buildDuplicateConfigurationUrl(pipeline.id)}
              onClick={() => onDuplicate(pipeline)}
            />
          )}
        </Stack>
      </Stack>
    </div>
  );

  return (
    <Drawer title={pipeline.name} subtitle={subtitle} size="md" onClose={onClose}>
      <TabsBar>
        {TABS.map((tab) => (
          <Tab
            key={tab.id}
            label={tab.label}
            active={activeTab === tab.id}
            onChangeTab={() => onChangeTab(tab.id)}
            data-testid={`pipeline-drawer-tab-${tab.id}`}
          />
        ))}
      </TabsBar>
      <TabContent className={styles.tabContent}>
        {TABS.filter((t) => visited.has(t.id) || t.id === activeTab).map((tab) => (
          <div key={tab.id} hidden={tab.id !== activeTab} className={styles.tabPanel}>
            {tab.id === PipelineDrawerTabs.Overview && <PipelineOverviewTab pipeline={pipeline} graph={graph} />}
            {tab.id === PipelineDrawerTabs.Configuration && (
              <PipelineConfigurationTab pipeline={pipeline} graph={graph} />
            )}
            {tab.id === PipelineDrawerTabs.MatchedCollectors && <MatchedCollectorsTab pipeline={pipeline} />}
          </div>
        ))}
      </TabContent>
    </Drawer>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  subtitle: css({
    marginTop: theme.spacing(1),
  }),
  tabContent: css({
    paddingTop: theme.spacing(2),
  }),
  tabPanel: css({
    '&[hidden]': {
      display: 'none',
    },
  }),
});
