import React from 'react';

import { Collector } from '../../../../gen/collector/v2/collector_pb';
import { ColumnId } from '../../types';
import {
  ActionsCell,
  AttributesCell,
  IDCell,
  LastModifiedCell,
  LastSeenCell,
  OSCell,
  SelectCell,
  StatusCell,
  VersionCell,
} from './cells';

export interface ColumnDef {
  id: ColumnId;
  header: string;
  /** Server-side sortable (ListCollectors supports ID and LAST_MODIFIED). */
  sortable?: boolean;
  /** Can be hidden through "Edit table". */
  hideable: boolean;
  width?: string | number;
  render: (collector: Collector) => React.ReactNode;
}

export const SELECT_COLUMN: ColumnDef = {
  id: ColumnId.Select,
  header: '',
  hideable: false,
  width: 40,
  render: (c) => <SelectCell collector={c} />,
};

export const DATA_COLUMNS: ColumnDef[] = [
  { id: ColumnId.ID, header: 'Name / ID', sortable: true, hideable: false, render: (c) => <IDCell collector={c} /> },
  { id: ColumnId.Status, header: 'Status', hideable: true, width: 80, render: (c) => <StatusCell collector={c} /> },
  {
    id: ColumnId.LastSeen,
    header: 'Last connection',
    hideable: true,
    render: (c) => <LastSeenCell collector={c} />,
  },
  { id: ColumnId.Version, header: 'Version', hideable: true, render: (c) => <VersionCell collector={c} /> },
  { id: ColumnId.OS, header: 'OS', hideable: true, width: 70, render: (c) => <OSCell collector={c} /> },
  { id: ColumnId.Attributes, header: 'Attributes', hideable: true, render: (c) => <AttributesCell collector={c} /> },
  {
    id: ColumnId.LastModified,
    header: 'Last modified',
    sortable: true,
    hideable: true,
    render: (c) => <LastModifiedCell collector={c} />,
  },
];

export const ACTIONS_COLUMN: ColumnDef = {
  id: ColumnId.Actions,
  header: '',
  hideable: false,
  width: 48,
  render: (c) => <ActionsCell collector={c} />,
};

export const HIDEABLE_COLUMNS = DATA_COLUMNS.filter((c) => c.hideable);
