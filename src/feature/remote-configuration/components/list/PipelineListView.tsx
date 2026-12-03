import { css } from '@emotion/css';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { locationService } from '@grafana/runtime';
import {
  Button,
  Combobox,
  ComboboxOption,
  Icon,
  IconButton,
  Input,
  LoadingPlaceholder,
  Tooltip,
  useStyles2,
} from '@grafana/ui';

import { CREATE_CONFIGURATION_URL } from '../../../../constants';
import { canWritePipelines, PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { ListPipelinesRequest_SortBy, Pipeline } from '../../../../gen/pipeline/v2/pipeline_pb';
import { usePipelineByName, usePipelinesInfinite } from '../../api/hooks';
import {
  buildDuplicateConfigurationUrl,
  buildPipelinesHistoryUrl,
  buildUpdateConfigurationUrl,
  filterParam,
  isPipelineDuplicateDisabled,
  pipelineActiveSearchParam,
  PipelineDrawerTabs,
  pipelineNameSearchParam,
  pipelineTabSearchParam,
} from '../../utils/pipelines';
import { PipelineDetailDrawer } from '../drawer/PipelineDetailDrawer';
import { ErrorAlert } from '../shared/ErrorAlert';
import { DeleteConfigurationModal } from './DeleteConfigurationModal';
import { DeletePipelinesModal } from './DeletePipelinesModal';
import { PipelineSort, PipelinesTable } from './PipelinesTable';
import { ToggleActiveModal } from './ToggleActiveModal';

type ActiveFilter = 'all' | 'active' | 'inactive';

const ACTIVE_FILTER_OPTIONS: Array<ComboboxOption<ActiveFilter>> = [
  { label: 'All', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
];

function toActiveFilter(value: string | null): ActiveFilter {
  return value === 'active' || value === 'inactive' ? value : 'all';
}

export function PipelineListView() {
  const styles = useStyles2(getStyles);
  const [params, setParams] = useSearchParams();
  const canWrite = canWritePipelines();

  const filterFromUrl = params.get(filterParam) ?? '';
  const [filter, setFilter] = useState(filterFromUrl);
  const [debouncedFilter, setDebouncedFilter] = useState(filterFromUrl.trim());
  const activeFilter = toActiveFilter(params.get(pipelineActiveSearchParam));
  const [sort, setSort] = useState<PipelineSort | null>(null);
  const [selection, setSelection] = useState<{ key: string; names: Set<string> }>({ key: '', names: new Set() });
  const [removePipeline, setRemovePipeline] = useState<Pipeline>();
  const [togglePipeline, setTogglePipeline] = useState<Pipeline>();
  const [showBulkDelete, setShowBulkDelete] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedFilter(filter.trim()), 300);
    return () => clearTimeout(t);
  }, [filter]);

  // Keep the input in sync with back/forward navigation.
  const [syncedUrlFilter, setSyncedUrlFilter] = useState(filterFromUrl);
  if (syncedUrlFilter !== filterFromUrl) {
    setSyncedUrlFilter(filterFromUrl);
    setFilter(filterFromUrl);
  }

  const listParams = useMemo(
    () => ({
      name: debouncedFilter,
      enabled: activeFilter === 'all' ? undefined : activeFilter === 'active',
      sortBy: sort?.column === 'name' ? ListPipelinesRequest_SortBy.NAME : ListPipelinesRequest_SortBy.LAST_MODIFIED,
      sortDescending: sort ? sort.desc : true,
    }),
    [debouncedFilter, activeFilter, sort]
  );

  const { pipelines, isLoading, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, error, isSuccess } =
    usePipelinesInfinite(listParams);

  // Selection is scoped to the current search/sort and limited to rows that are still loaded.
  const listKey = JSON.stringify(listParams);
  const selected = useMemo(() => {
    if (selection.key !== listKey) {
      return new Set<string>();
    }
    const loaded = new Set(pipelines.map((p) => p.name));
    return new Set(Array.from(selection.names).filter((n) => loaded.has(n)));
  }, [selection, listKey, pipelines]);
  const setSelected = useCallback((names: Set<string>) => setSelection({ key: listKey, names }), [listKey]);

  // Drawer deep link: ?pipeline_name=<name>
  const drawerName = params.get(pipelineNameSearchParam);
  const fromList = drawerName ? pipelines.find((p) => p.name === drawerName) : undefined;
  const byName = usePipelineByName(drawerName ?? undefined, isSuccess && !!drawerName && !fromList);
  const drawerPipeline = fromList ?? byName.data;

  useEffect(() => {
    if (drawerName && !fromList && byName.isError) {
      setParams(
        (p) => {
          p.delete(pipelineNameSearchParam);
          p.delete(pipelineTabSearchParam);
          return p;
        },
        { replace: true }
      );
    }
  }, [drawerName, fromList, byName.isError, setParams]);

  const onFilterChange = (value: string) => {
    setFilter(value);
    setParams(
      (p) => {
        if (value) {
          p.set(filterParam, value);
        } else {
          p.delete(filterParam);
        }
        return p;
      },
      { replace: true }
    );
  };

  const onActiveFilterChange = (option: ComboboxOption<ActiveFilter>) => {
    setParams((p) => {
      if (option.value === 'all') {
        p.delete(pipelineActiveSearchParam);
      } else {
        p.set(pipelineActiveSearchParam, option.value);
      }
      return p;
    });
  };

  const onOpen = useCallback(
    (pipeline: Pipeline, tab?: PipelineDrawerTabs) => {
      setParams((p) => {
        p.set(pipelineNameSearchParam, pipeline.name);
        if (tab && tab !== PipelineDrawerTabs.Overview) {
          p.set(pipelineTabSearchParam, tab);
        } else {
          p.delete(pipelineTabSearchParam);
        }
        return p;
      });
    },
    [setParams]
  );

  const onEdit = useCallback((pipeline: Pipeline) => {
    if (pipeline.id) {
      locationService.push(buildUpdateConfigurationUrl(pipeline.id));
    }
  }, []);

  const onDuplicate = useCallback((pipeline: Pipeline) => {
    if (pipeline.id && !isPipelineDuplicateDisabled(pipeline)) {
      locationService.push(buildDuplicateConfigurationUrl(pipeline.id));
    }
  }, []);

  const selectedPipelines = pipelines.filter((p) => selected.has(p.name));

  return (
    <div>
      <div className={styles.controls}>
        <div className={styles.search}>
          <Input
            value={filter}
            onChange={(e) => onFilterChange(e.currentTarget.value)}
            prefix={<Icon name="search" />}
            suffix={
              filter ? (
                <IconButton name="times" size="sm" aria-label="Clear filter" onClick={() => onFilterChange('')} />
              ) : undefined
            }
            placeholder="Find a pipeline by name"
            aria-label="Find a pipeline by name"
          />
        </div>
        <label htmlFor="remote-configuration-active-filter" className={styles.visuallyHidden}>
          Show active, inactive or all pipelines
        </label>
        <Combobox<ActiveFilter>
          id="remote-configuration-active-filter"
          options={ACTIVE_FILTER_OPTIONS}
          value={activeFilter}
          onChange={onActiveFilterChange}
          width={16}
        />
        <div className={styles.buttons}>
          {selected.size > 0 && (
            <Tooltip content={canWrite ? 'Remove every checked pipeline' : PIPELINE_WRITE_DENIED_TEXT}>
              <span>
                <Button
                  icon="trash-alt"
                  variant="secondary"
                  disabled={!canWrite}
                  aria-label="Delete checked pipelines"
                  onClick={() => setShowBulkDelete(true)}
                >
                  Delete ({selected.size})
                </Button>
              </span>
            </Tooltip>
          )}
          <Button
            icon="plus"
            disabled={!canWrite}
            tooltip={!canWrite ? PIPELINE_WRITE_DENIED_TEXT : undefined}
            onClick={() => locationService.push(CREATE_CONFIGURATION_URL)}
          >
            New pipeline
          </Button>
        </div>
      </div>

      {!!error && <ErrorAlert error={error} title="Could not load pipelines" />}

      {isLoading && pipelines.length === 0 ? (
        <LoadingPlaceholder text="Loading..." />
      ) : (
        !error && (
          <PipelinesTable
            pipelines={pipelines}
            sort={sort}
            onSortChange={setSort}
            selected={selected}
            onSelectedChange={setSelected}
            hasNextPage={!!hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            fetchNextPage={fetchNextPage}
            isRefetching={(isFetching && !isFetchingNextPage) || filter.trim() !== debouncedFilter}
            highlightedName={drawerName}
            nameFilter={debouncedFilter}
            onClearFilter={() => onFilterChange('')}
            onOpen={onOpen}
            onEdit={onEdit}
            onDuplicate={onDuplicate}
            onHistory={(p) => locationService.push(buildPipelinesHistoryUrl(p.id ?? p.name))}
            onRemove={setRemovePipeline}
            onActiveChange={setTogglePipeline}
          />
        )
      )}

      {removePipeline && (
        <DeleteConfigurationModal
          pipeline={removePipeline}
          onClose={() => setRemovePipeline(undefined)}
          onDeleted={() => {
            if (drawerName === removePipeline.name) {
              setParams((p) => {
                p.delete(pipelineNameSearchParam);
                p.delete(pipelineTabSearchParam);
                return p;
              });
            }
          }}
        />
      )}
      {showBulkDelete && selectedPipelines.length > 0 && (
        <DeletePipelinesModal
          pipelines={selectedPipelines}
          onClose={() => setShowBulkDelete(false)}
          onDeleted={(names) => setSelected(new Set(Array.from(selected).filter((n) => !names.includes(n))))}
        />
      )}
      {togglePipeline && <ToggleActiveModal pipeline={togglePipeline} onClose={() => setTogglePipeline(undefined)} />}
      {drawerPipeline && <PipelineDetailDrawer pipeline={drawerPipeline} onEdit={onEdit} onDuplicate={onDuplicate} />}
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  controls: css({
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: theme.spacing(1),
    marginBottom: theme.spacing(2),
  }),
  search: css({
    flex: '1 1 320px',
    maxWidth: 600,
  }),
  buttons: css({
    display: 'flex',
    gap: theme.spacing(1),
    marginLeft: 'auto',
  }),
  visuallyHidden: css({
    position: 'absolute',
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
    border: 0,
  }),
});
