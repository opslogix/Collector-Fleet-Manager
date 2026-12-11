import React from 'react';

import { Badge, BadgeColor, Tooltip } from '@grafana/ui';

import { formatFullDate, formatTimeAgo } from '../../collector-list/utils/collector';
import { DeviceState, DeviceStatus } from '../api';

export const STATUS_META: Record<DeviceStatus, { text: string; color: BadgeColor; tooltip: string }> = {
  responding: { text: 'Responding', color: 'green', tooltip: 'Answered SNMP at its last poll.' },
  not_responding: {
    text: 'Not responding',
    color: 'red',
    tooltip: 'Answered SNMP before but has missed several polls: it may be down, or the credentials changed.',
  },
  neighbor_only: {
    text: 'Neighbor only',
    color: 'darkgrey',
    tooltip:
      'Known only from another device’s LLDP/CDP table. It has not answered SNMP, either because it is not polled or because the credentials do not work for it.',
  },
};

export const STATE_META: Record<DeviceState, { text: string; color: BadgeColor; tooltip: string }> = {
  new: { text: 'New', color: 'blue', tooltip: 'Discovered and not yet reviewed.' },
  acknowledged: { text: 'Acknowledged', color: 'green', tooltip: 'Reviewed and part of the inventory.' },
  ignored: {
    text: 'Ignored',
    color: 'darkgrey',
    tooltip: 'Hidden from the default view. It keeps being polled while it is in a discovery range.',
  },
};

export const KIND_LABEL: Record<string, string> = {
  router: 'Router',
  switch: 'Switch',
  firewall: 'Firewall',
  wireless: 'Wireless',
  server: 'Server',
  storage: 'Storage',
  printer: 'Printer',
  power: 'Power',
  unknown: 'Unknown',
};

export function StatusBadge({ status }: { status: DeviceStatus }) {
  const m = STATUS_META[status];
  return (
    <Tooltip content={m.tooltip}>
      <span>
        <Badge color={m.color} text={m.text} />
      </span>
    </Tooltip>
  );
}

export function StateBadge({ state }: { state: DeviceState }) {
  const m = STATE_META[state];
  return (
    <Tooltip content={m.tooltip}>
      <span>
        <Badge color={m.color} text={m.text} />
      </span>
    </Tooltip>
  );
}

function toDate(value: string | undefined): Date | undefined {
  if (!value || value.startsWith('0001-')) {
    return undefined;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function TimeAgo({ value }: { value?: string }) {
  const d = toDate(value);
  if (!d) {
    return <span>-</span>;
  }
  return (
    <Tooltip content={formatFullDate(d) ?? ''}>
      <span>{formatTimeAgo(d)}</span>
    </Tooltip>
  );
}

export function dateValue(value: string | undefined): number {
  return toDate(value)?.getTime() ?? 0;
}
