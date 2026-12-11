// Retakes the README screenshots in docs/images from the local dev stack.
//
//   docker compose --profile snmp up -d   # with a discovery and a scrape pipeline set up
//   npm run screenshots
//
// Uses the installed Google Chrome and Grafana's anonymous access in the dev stack.
const { chromium } = require('@playwright/test');

const base = process.env.GRAFANA_URL ?? 'http://localhost:3000';
const app = `${base}/a/opslogix-collectorfleetmanager-app`;
const out = 'docs/images';

const shots = [
  { file: 'fleet-overview.png', url: '/fleet-management/overview' },
  {
    file: 'collector-detail.png',
    url: '/fleet-management/fleet-inventory',
    click: ['text=alloy-prod-1', 'role=tab[name="Configuration"]'],
  },
  { file: 'remote-configuration.png', url: '/fleet-management/remote-configuration' },
  { file: 'discovered-hosts.png', url: '/discovered-hosts' },
  { file: 'network-devices.png', url: '/network-devices' },
  { file: 'network-device-detail.png', url: '/network-devices', click: ['role=cell >> text=core-sw1'] },
  { file: 'network-neighbors.png', url: '/network-devices/neighbors' },
  { file: 'network-discoveries.png', url: '/network-devices/discoveries' },
];

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, colorScheme: 'dark' });
  for (const s of shots) {
    await page.goto(app + s.url);
    await page.waitForTimeout(5000);
    for (const c of s.click ?? []) {
      await page.locator(c).first().click();
      await page.waitForTimeout(2500);
    }
    await page.mouse.move(1599, 959);
    await page.screenshot({ path: `${out}/${s.file}` });
    console.log(`saved ${out}/${s.file}`);
  }
  await browser.close();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
