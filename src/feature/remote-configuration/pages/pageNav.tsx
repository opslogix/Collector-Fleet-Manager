import React from 'react';

import { NavModelItem } from '@grafana/data';

import { REMOTE_CONFIGURATION_URL } from '../../../constants';
import { fleetManagementIconSvg } from '../../common/components/FleetIcon';

/** Breadcrumb: Fleet Management > Remote Configuration > {text}. */
export function remoteConfigurationPageNav(text: string, parentUrl = REMOTE_CONFIGURATION_URL): NavModelItem {
  return {
    text,
    img: fleetManagementIconSvg,
    hideFromBreadcrumbs: false,
    parentItem: {
      text: 'Remote Configuration',
      url: parentUrl,
    },
  };
}

export const renderFleetTitle = () => <h1>Fleet Management</h1>;
