import React from 'react';

import { IconName } from '@grafana/data';
import { Button, LinkButton, Tooltip } from '@grafana/ui';

import { PIPELINE_WRITE_DENIED_TEXT } from '../../../common/utils/permissions';

interface ActionButtonProps {
  icon: IconName;
  tooltip: string;
  ariaLabel: string;
  onClick?: () => void;
  href?: string;
  /** Write permission for the action; false disables it with the permission tooltip. */
  allowed?: boolean;
  /** Disables the action for another reason, shown as tooltip. */
  disabledReason?: string;
  testId?: string;
  size?: 'sm' | 'md';
  fill?: 'text' | 'outline';
}

/** Icon-only row/drawer action with a tooltip that explains why it is disabled. */
export function ActionButton({
  icon,
  tooltip,
  ariaLabel,
  onClick,
  href,
  allowed = true,
  disabledReason,
  testId,
  size = 'md',
  fill = 'text',
}: ActionButtonProps) {
  const disabled = !allowed || !!disabledReason;
  const content = disabledReason ?? (allowed ? tooltip : PIPELINE_WRITE_DENIED_TEXT);
  const common = {
    icon,
    variant: 'secondary' as const,
    fill,
    size,
    'aria-label': ariaLabel,
    disabled,
    'data-testid': testId,
  };
  return (
    <Tooltip content={content}>
      {/* A disabled button gets no hover events, so the span keeps the tooltip working. */}
      <span>
        {href && !disabled ? (
          <LinkButton
            {...common}
            href={href}
            onClick={(e: React.MouseEvent) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || !onClick) {
                return;
              }
              e.preventDefault();
              onClick();
            }}
          />
        ) : (
          <Button {...common} onClick={() => !disabled && onClick?.()} />
        )}
      </span>
    </Tooltip>
  );
}
