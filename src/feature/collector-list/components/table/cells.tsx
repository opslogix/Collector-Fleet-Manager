import { css } from '@emotion/css';
import React, { useState } from 'react';

import { GrafanaTheme2 } from '@grafana/data';
import { Button, Checkbox, Tooltip, useStyles2 } from '@grafana/ui';

import { Collector } from '../../../../gen/collector/v2/collector_pb';
import { COLLECTOR_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';
import { ATTRIBUTE_ACTION_EDIT, ATTRIBUTE_ACTION_PARAM, COLLECTOR_TAB_PARAM } from '../../constants';
import {
  formatFullDate,
  formatTimeAgo,
  getCollectorDisplay,
  getCollectorOs,
  getCollectorVersion,
  getModifiedDate,
  getVisibleAttributes,
  osDisplayName,
  toDate,
} from '../../utils/collector';
import { AttributeBadges } from '../AttributeBadges';
import { CollectorStatus } from '../CollectorStatus';
import { useInventoryContext } from '../InventoryContext';
import { OS_ICONS } from './osIcons';

interface CellProps {
  collector: Collector;
}

export function SelectCell({ collector }: CellProps) {
  const { isSelected, toggleSelected } = useInventoryContext();
  return (
    <Checkbox
      value={isSelected(collector.id)}
      onChange={() => toggleSelected(collector.id)}
      aria-label={`Select ${collector.id}`}
    />
  );
}

export function IDCell({ collector }: CellProps) {
  const styles = useStyles2(getStyles);
  const { openCollector } = useInventoryContext();
  const display = getCollectorDisplay(collector);
  return (
    <div className={styles.labels}>
      <button
        type="button"
        className={styles.link}
        onClick={(e) => {
          e.stopPropagation();
          openCollector(collector.id);
        }}
        aria-label={`View collector ${collector.id}`}
      >
        {display.primary}
      </button>
      {display.hasDistinctName && <span className={styles.secondary}>{display.secondary}</span>}
    </div>
  );
}

export function StatusCell({ collector }: CellProps) {
  return (
    <CollectorStatus
      healthStatus={collector.state?.status}
      remoteConfigStatus={collector.state?.remoteConfigStatus?.status}
      markedInactive={!!toDate(collector.markedInactiveAt)}
    />
  );
}

export function LastSeenCell({ collector }: CellProps) {
  const lastSeen = toDate(collector.state?.lastSeen);
  if (!lastSeen) {
    return null;
  }
  return (
    <Tooltip content={formatFullDate(lastSeen) ?? ''}>
      <span>{formatTimeAgo(lastSeen)}</span>
    </Tooltip>
  );
}

export function VersionCell({ collector }: CellProps) {
  return <span>{getCollectorVersion(collector)}</span>;
}

export function OSCell({ collector }: CellProps) {
  const styles = useStyles2(getStyles);
  const [logoFailed, setLogoFailed] = useState(false);
  const os = getCollectorOs(collector);
  const name = osDisplayName(os);
  const logo = os ? OS_ICONS[os.toLowerCase()] : undefined;
  if (!logo || logoFailed) {
    return <span>{name}</span>;
  }
  return (
    <Tooltip content={name}>
      <img src={logo} alt={name} className={styles.osLogo} onError={() => setLogoFailed(true)} />
    </Tooltip>
  );
}

export function AttributesCell({ collector }: CellProps) {
  const styles = useStyles2(getStyles);
  const { canWrite, openCollector } = useInventoryContext();
  const { remote, local } = getVisibleAttributes(collector);
  return (
    <div className={styles.attributes}>
      <AttributeBadges attributes={remote} color="blue" source="Remote: assigned from Fleet Management" />
      <AttributeBadges attributes={local} color="grey" source="Local: declared in the collector’s own config" />
      {canWrite && (
        <Tooltip content="Edit attributes">
          <Button
            icon="edit"
            variant="secondary"
            fill="text"
            size="sm"
            aria-label="Edit attributes"
            onClick={(e) => {
              e.stopPropagation();
              openCollector(collector.id, {
                [COLLECTOR_TAB_PARAM]: 'attributes',
                [ATTRIBUTE_ACTION_PARAM]: ATTRIBUTE_ACTION_EDIT,
              });
            }}
          />
        </Tooltip>
      )}
    </div>
  );
}

export function LastModifiedCell({ collector }: CellProps) {
  const date = getModifiedDate(collector);
  return <span title={formatFullDate(date)}>{formatTimeAgo(date) ?? 'N/A'}</span>;
}

export function ActionsCell({ collector }: CellProps) {
  const { canWrite, requestDelete } = useInventoryContext();
  return (
    <Tooltip content={canWrite ? 'Delete' : COLLECTOR_WRITE_DENIED_TEXT}>
      <span>
        <Button
          icon="trash-alt"
          variant="secondary"
          fill="text"
          size="sm"
          aria-label="Delete"
          disabled={!canWrite}
          onClick={(e) => {
            e.stopPropagation();
            requestDelete(collector);
          }}
        />
      </span>
    </Tooltip>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  labels: css({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    minWidth: theme.spacing(20),
  }),
  link: css({
    background: 'none',
    border: 'none',
    padding: 0,
    textAlign: 'left',
    color: theme.colors.text.link,
    cursor: 'pointer',
    overflowWrap: 'anywhere',
    '&:hover': { textDecoration: 'underline' },
  }),
  secondary: css({
    color: theme.colors.text.secondary,
    fontSize: theme.typography.bodySmall.fontSize,
    fontFamily: theme.typography.fontFamilyMonospace,
    overflowWrap: 'anywhere',
  }),
  osLogo: css({ width: 20, height: 20, objectFit: 'contain', display: 'block' }),
  attributes: css({
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    maxWidth: theme.spacing(80),
  }),
});
