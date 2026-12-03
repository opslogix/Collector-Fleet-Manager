import React from 'react';

import { logoDataUrl } from '../brand';

/** Page icon: the CollectorFleetManager logo. */
export const fleetManagementIconSvg = logoDataUrl;

export const FleetIcon = ({ size = 24 }: { size?: number }) => (
  <img src={fleetManagementIconSvg} width={size} height={size} alt="" />
);
