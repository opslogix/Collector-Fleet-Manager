import React from 'react';

import { PluginPage } from '@grafana/runtime';

import { DISCOVERED_HOSTS_URL } from '../../constants';
import DiscoveredHosts from './DiscoveredHosts';

const DiscoveredHostsPage = () => (
  <PluginPage
    pageNav={{ text: 'Discovered hosts', url: DISCOVERED_HOSTS_URL, hideFromBreadcrumbs: true }}
    subTitle="Hosts your collectors scrape, and whether a collector of their own manages them"
  >
    <DiscoveredHosts />
  </PluginPage>
);

export default DiscoveredHostsPage;
