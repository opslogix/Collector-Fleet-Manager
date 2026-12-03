import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Alert, Button, Collapse, Icon, Modal, Stack, useStyles2 } from '@grafana/ui';

import { errorMessage } from '../../../../api/queryClient';
import { collectorClient, fleetClient } from '../../../../api/transport';
import { invalidateCollectors } from '../../hooks/listPolling';
import { useChunkedBulk } from '../../hooks/useChunkedBulk';
import { AttributePair, AttributeReplacePair } from '../../types';
import { buildBulkOperations } from '../../utils/bulkOps';
import { pluralizeWithCount } from '../../utils/countText';
import {
  AttributeNameSelect,
  AttributePairsEditor,
  AttributeValueSelect,
  emptyPair,
} from '../attributes/AttributePairsEditor';
import { BulkProgressBar } from './BulkProgressBar';
import { BulkTarget, bulkTargetCount } from './bulkTarget';

interface Props {
  target: BulkTarget;
  onClose: () => void;
}

const emptyReplace = (): AttributeReplacePair => ({ current: emptyPair(), next: emptyPair() });
const named = (p: AttributePair) => p.name !== '';

function Section({ label, description, children }: { label: string; description: string; children: React.ReactNode }) {
  const styles = useStyles2(getStyles);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Collapse
      label={
        <Stack direction="column" alignItems="flex-start" gap={0}>
          <h4 className={styles.flush}>{label}</h4>
          <p className={styles.flush}>{description}</p>
        </Stack>
      }
      isOpen={isOpen}
      onToggle={() => setIsOpen(!isOpen)}
    >
      <div className={styles.sectionBody}>{children}</div>
    </Collapse>
  );
}

function ReplaceEditor({
  rows,
  onChange,
  excludedNames,
}: {
  rows: AttributeReplacePair[];
  onChange: (rows: AttributeReplacePair[]) => void;
  excludedNames: string[];
}) {
  const styles = useStyles2(getStyles);
  const set = (index: number, side: 'current' | 'next', patch: Partial<AttributePair>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, [side]: { ...r[side], ...patch } } : r)));
  const remove = (index: number) => onChange(rows.length === 1 ? [emptyReplace()] : rows.filter((_, i) => i !== index));
  const addDisabled = rows.some((r) => !named(r.current) || !named(r.next));

  return (
    <Stack direction="column" gap={1}>
      <div className={styles.replaceLabels}>
        <span className={styles.replaceLabel}>Current attributes</span>
        <span className={styles.replaceLabel}>New attributes</span>
      </div>
      {rows.map((row, index) => {
        const takenCurrent = [...excludedNames, ...rows.filter((_, i) => i !== index).map((r) => r.current.name)];
        const takenNext = [...excludedNames, ...rows.filter((_, i) => i !== index).map((r) => r.next.name)];
        return (
          <div key={row.current.id} className={styles.replaceRow}>
            <Stack gap={0} alignItems="flex-start">
              <AttributeNameSelect
                className={styles.field}
                value={row.current.name}
                taken={takenCurrent.filter(Boolean)}
                onChange={(name) => set(index, 'current', { name })}
              />
              <Button className={styles.equals} variant="secondary" disabled>
                =
              </Button>
              <AttributeValueSelect
                className={styles.field}
                attributeName={row.current.name}
                value={row.current.value}
                onChange={(value) => set(index, 'current', { value })}
              />
            </Stack>
            <Icon name="arrow-right" className={styles.arrow} />
            <Stack gap={0} alignItems="flex-start">
              <AttributeNameSelect
                className={styles.field}
                value={row.next.name}
                taken={takenNext.filter(Boolean)}
                onChange={(name) => set(index, 'next', { name })}
              />
              <Button className={styles.equals} variant="secondary" disabled>
                =
              </Button>
              <AttributeValueSelect
                className={styles.field}
                attributeName={row.next.name}
                value={row.next.value}
                onChange={(value) => set(index, 'next', { value })}
              />
            </Stack>
            <Button variant="secondary" icon="times" aria-label="Remove attribute" onClick={() => remove(index)} />
          </div>
        );
      })}
      <div>
        <Button
          icon="plus"
          variant="secondary"
          aria-label="Add attribute"
          disabled={addDisabled}
          tooltip={addDisabled ? 'Fill in every row before adding another' : 'Add attribute'}
          onClick={() => onChange([...rows, emptyReplace()])}
        />
      </div>
    </Stack>
  );
}

/** "Bulk edit remote attributes": add, remove and replace remote attributes on the selected collectors. */
export function BulkEditAttributesModal({ target, onClose }: Props) {
  const styles = useStyles2(getStyles);
  const [add, setAdd] = useState<AttributePair[]>([emptyPair()]);
  const [remove, setRemove] = useState<AttributePair[]>([emptyPair()]);
  const [replace, setReplace] = useState<AttributeReplacePair[]>([emptyReplace()]);
  const [error, setError] = useState<string>();
  const [partial, setPartial] = useState<{ success: number; failed: number }>();
  const { run, runOnce, progress } = useChunkedBulk();
  const count = bulkTargetCount(target);

  const names = (pairs: AttributePair[]) => pairs.map((p) => p.name).filter(Boolean);
  const replaceNames = replace.flatMap((r) => [r.current.name, r.next.name]).filter(Boolean);

  const changed =
    add.some((a) => named(a) && a.value !== '') ||
    remove.some(named) ||
    replace.some((r) => named(r.current) && named(r.next));

  const onApply = async () => {
    setError(undefined);
    setPartial(undefined);
    const ops = buildBulkOperations({ add: add.filter((a) => a.value !== ''), remove, replace });
    if (ops.length === 0) {
      return;
    }
    if (target.kind === 'filter') {
      try {
        await runOnce(() =>
          fleetClient.editCollectors({
            selection: { filter: target.filter, skipIds: target.excludeIds, expectedTotal: target.expectedCount },
            ops,
          })
        );
        invalidateCollectors();
        onClose();
      } catch (err) {
        setError(errorMessage(err));
      }
      return;
    }
    const outcome = await run(target.ids, (ids) => collectorClient.bulkUpdateCollectors({ ids, ops }));
    invalidateCollectors();
    if (outcome.failedIds.length === 0) {
      onClose();
    } else if (outcome.successCount > 0) {
      setPartial({ success: outcome.successCount, failed: outcome.failedIds.length });
    } else {
      setError(
        `${pluralizeWithCount(outcome.failedIds.length, 'collector')} could not be updated. ${errorMessage(outcome.firstError)}`
      );
    }
  };

  const busy = progress.isPending;
  const noTarget = count === 0;

  return (
    <Modal
      className={styles.modal}
      title="Edit remote attributes"
      isOpen
      closeOnEscape={!busy}
      closeOnBackdropClick={!busy}
      onDismiss={busy ? undefined : onClose}
    >
      <p className={styles.description}>
        Change the remote attributes of several collectors at once: add new ones, drop existing ones, or swap one
        attribute for another.
        {count !== undefined && <> Affects {pluralizeWithCount(count, 'selected collector')}.</>}
      </p>

      <Section label="Add attributes" description="Each pair is set on every collector in the selection.">
        <AttributePairsEditor pairs={add} onChange={setAdd} excludedNames={[...names(remove), ...replaceNames]} />
      </Section>
      <Section
        label="Remove attributes"
        description="The named attributes are taken off every collector in the selection."
      >
        <AttributePairsEditor
          pairs={remove}
          onChange={setRemove}
          excludedNames={[...names(add), ...replaceNames]}
          nameOnly
        />
      </Section>
      <Section
        label="Replace attributes"
        description="Wherever a selected collector has the attribute on the left, it is swapped for the one on the right."
      >
        <ReplaceEditor rows={replace} onChange={setReplace} excludedNames={[...names(add), ...names(remove)]} />
      </Section>

      <BulkProgressBar action="Processing" progress={progress} />
      {partial && (
        <Alert severity="warning" title="Only partly done" onRemove={() => setPartial(undefined)}>
          {pluralizeWithCount(partial.success, 'collector')} updated; {pluralizeWithCount(partial.failed, 'collector')}{' '}
          could not be updated and may be missing some changes.
        </Alert>
      )}
      {error && (
        <Alert severity="error" title="Error" onRemove={() => setError(undefined)}>
          {error}
        </Alert>
      )}

      <Stack justifyContent="flex-end" alignItems="center">
        {noTarget && <span className={styles.reason}>Nothing selected: pick one or more collectors first</span>}
        <Button variant="secondary" fill="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          onClick={onApply}
          disabled={!changed || busy || noTarget}
          aria-busy={busy}
          variant={changed ? 'primary' : 'secondary'}
        >
          {busy ? 'Applying changes...' : 'Apply changes'}
        </Button>
      </Stack>
    </Modal>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  modal: css({ width: '1400px', maxWidth: '95vw' }),
  description: css({ marginTop: 0, paddingBottom: theme.spacing(2) }),
  flush: css({ margin: 0 }),
  sectionBody: css({ margin: theme.spacing(0, 3, 2, 3) }),
  replaceLabels: css({ display: 'flex', gap: theme.spacing(4) }),
  replaceLabel: css({
    width: 'calc(50% - 24px)',
    maxWidth: 532,
    fontWeight: theme.typography.fontWeightMedium,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
  replaceRow: css({
    display: 'flex',
    alignItems: 'flex-start',
    gap: theme.spacing(1),
    '@media screen and (max-width: 1300px)': { flexDirection: 'column' },
  }),
  arrow: css({ margin: theme.spacing(1) }),
  field: css({ minWidth: 220, width: 250 }),
  equals: css({ padding: '0 10px' }),
  reason: css({ color: theme.colors.text.secondary, marginRight: theme.spacing(1) }),
});
