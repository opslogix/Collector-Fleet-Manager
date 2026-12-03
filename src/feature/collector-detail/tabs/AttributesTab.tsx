import { css } from '@emotion/css';
import { useMutation } from '@tanstack/react-query';
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, Column, ConfirmModal, Icon, InteractiveTable, Stack, Tooltip, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../api/queryClient';
import { collectorClient } from '../../../api/transport';
import { Collector } from '../../../gen/collector/v2/collector_pb';
import { COLLECTOR_WRITE_DENIED_TEXT, canWriteCollectors } from '../../common/utils/permissions';
import { AttributeBadges } from '../../collector-list/components/AttributeBadges';
import { AttributePairsEditor, emptyPair } from '../../collector-list/components/attributes/AttributePairsEditor';
import { ATTRIBUTE_ACTION_EDIT, ATTRIBUTE_ACTION_PARAM } from '../../collector-list/constants';
import { invalidateCollectors } from '../../collector-list/hooks/listPolling';
import { AttributePair } from '../../collector-list/types';
import { attributesEqual, pairsToAttributes } from '../../collector-list/utils/bulkOps';
import { useCollectorDetail } from '../CollectorDetailContext';

interface LocalRow {
  id: string;
  name: string;
  value: string;
}

function toPairs(attrs: Record<string, string>): AttributePair[] {
  const keys = Object.keys(attrs).sort();
  return keys.length ? keys.map((k) => ({ id: `remote-${k}`, name: k, value: attrs[k] })) : [emptyPair()];
}

function useUpdateRemoteAttributes(collector: Collector) {
  return useMutation({
    mutationFn: (remoteAttributes: Record<string, string>) =>
      collectorClient.updateCollector({
        collector: {
          id: collector.id,
          name: collector.name,
          enabled: collector.enabled,
          collectorType: collector.collectorType,
          localAttributes: collector.localAttributes,
          remoteAttributes,
        },
      }),
    onSuccess: () => invalidateCollectors(),
  });
}

export function AttributesTab() {
  const styles = useStyles2(getStyles);
  const { collector } = useCollectorDetail();
  const canWrite = canWriteCollectors();
  const [params, setParams] = useSearchParams();
  const isEditing = params.get(ATTRIBUTE_ACTION_PARAM) === ATTRIBUTE_ACTION_EDIT && canWrite;
  const remote = useMemo(() => collector.remoteAttributes ?? {}, [collector.remoteAttributes]);
  // Edits in progress; null means "start from the server copy".
  const [draft, setDraft] = useState<AttributePair[] | null>(null);
  const [overrideToRemove, setOverrideToRemove] = useState<string | null>(null);
  const mutation = useUpdateRemoteAttributes(collector);

  // Drop the draft whenever editing starts or stops (including through the URL).
  const [wasEditing, setWasEditing] = useState(isEditing);
  if (wasEditing !== isEditing) {
    setWasEditing(isEditing);
    setDraft(null);
  }
  const pairs = draft ?? toPairs(remote);
  const setPairs = setDraft;

  const setEditing = (editing: boolean) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (editing) {
        next.set(ATTRIBUTE_ACTION_PARAM, ATTRIBUTE_ACTION_EDIT);
      } else {
        next.delete(ATTRIBUTE_ACTION_PARAM);
      }
      return next;
    });

  const edited = pairsToAttributes(pairs);
  const changed = !attributesEqual(edited, remote);
  const isRemovingAll = pairs.length === 1 && pairs[0].name === '';
  const valid = isRemovingAll || pairs.every((p) => p.name !== '' && p.value !== '');

  const local = collector.localAttributes ?? {};
  const localRows: LocalRow[] = Object.keys(local)
    .sort()
    .map((name) => ({ id: name, name, value: local[name] }));

  const columns: Array<Column<LocalRow>> = [
    { id: 'name', header: 'Property' },
    {
      id: 'value',
      header: 'Value',
      cell: ({ row: { original } }) => {
        const hasOverride = Object.hasOwn(remote, original.name) && remote[original.name] !== original.value;
        if (!hasOverride) {
          return <span>{original.value}</span>;
        }
        return (
          <Stack direction="row" gap={1} alignItems="center" wrap="wrap">
            <span className={styles.overridden}>{original.value}</span>
            <Icon name="arrow-right" aria-hidden className={styles.arrow} />
            <span>{remote[original.name]}</span>
            <Tooltip
              content={
                canWrite
                  ? `Removing the override brings back the local value "${original.value}".`
                  : COLLECTOR_WRITE_DENIED_TEXT
              }
            >
              <span className={styles.inline}>
                <Button
                  size="sm"
                  variant="secondary"
                  fill="outline"
                  icon="trash-alt"
                  aria-label={`Remove remote override for ${original.name}`}
                  disabled={!canWrite || mutation.isPending}
                  onClick={() => setOverrideToRemove(original.name)}
                >
                  Remove override
                </Button>
              </span>
            </Tooltip>
          </Stack>
        );
      },
    },
  ];

  const overrideFallback = overrideToRemove !== null ? local[overrideToRemove] : undefined;

  return (
    <Stack direction="column" gap={4}>
      <Stack direction="row" alignItems="center">
        <h3 className={styles.title}>Attributes</h3>
        <Tooltip content={canWrite ? 'Edit attributes' : COLLECTOR_WRITE_DENIED_TEXT}>
          <span className={styles.inline}>
            <Button
              icon="edit"
              variant="secondary"
              fill="text"
              aria-label="Edit attributes"
              disabled={!canWrite}
              data-testid="collector-detail-edit-attributes"
              onClick={() => setEditing(!isEditing)}
            />
          </span>
        </Tooltip>
      </Stack>

      <Stack direction="column" gap={2}>
        {isEditing ? (
          <AttributePairsEditor pairs={pairs} onChange={setPairs} disabled={mutation.isPending} />
        ) : Object.keys(remote).length ? (
          <div className={styles.badges}>
            <AttributeBadges attributes={remote} color="blue" source="Remote attribute" />
          </div>
        ) : (
          <span className={styles.muted}>
            This collector has no remote attributes yet. Click the edit button to set some.
          </span>
        )}
      </Stack>

      {mutation.error && (
        <Alert severity="error" title="Error">
          {errorMessage(mutation.error)}
        </Alert>
      )}

      {isEditing && (
        <Stack justifyContent="flex-end" direction="row" gap={2}>
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null);
              setEditing(false);
            }}
          >
            Cancel
          </Button>
          <Button
            variant={changed ? 'primary' : 'secondary'}
            disabled={!changed || !valid || mutation.isPending}
            onClick={() => mutation.mutate(edited, { onSuccess: () => setEditing(false) })}
            data-testid="collector-detail-apply-attributes"
          >
            {mutation.isPending ? 'Applying changes' : 'Apply changes'}
          </Button>
        </Stack>
      )}

      <Stack direction="column" gap={1}>
        <h4 className={styles.title}>Local attributes</h4>
        <InteractiveTable columns={columns} data={localRows} getRowId={(r: LocalRow) => r.id} />
      </Stack>

      <ConfirmModal
        isOpen={overrideToRemove !== null}
        title="Remove override"
        body={
          <>
            Drop the remote value set for <strong>{overrideToRemove}</strong>?
            {overrideFallback !== undefined ? (
              <>
                {' '}
                The collector goes back to reporting <strong>{overrideFallback}</strong>.
              </>
            ) : (
              <> The attribute will no longer carry a remotely set value.</>
            )}
          </>
        }
        confirmText="Remove"
        dismissText="Cancel"
        onConfirm={() => {
          if (overrideToRemove !== null) {
            const next = { ...remote };
            delete next[overrideToRemove];
            mutation.mutate(next);
          }
          setOverrideToRemove(null);
        }}
        onDismiss={() => setOverrideToRemove(null)}
      />
    </Stack>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  title: css({ margin: 0 }),
  inline: css({ display: 'inline-flex' }),
  badges: css({ display: 'flex', flexWrap: 'wrap' }),
  muted: css({ color: theme.colors.text.secondary }),
  overridden: css({ color: theme.colors.text.disabled, textDecoration: 'line-through' }),
  arrow: css({ color: theme.colors.text.secondary }),
});
