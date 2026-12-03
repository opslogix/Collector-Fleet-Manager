import { test, expect } from './fixtures';

test('shows the Fleet Management tabs', async ({ gotoPage, page }) => {
  await gotoPage('/fleet-management/overview');
  const tabs = page.getByTestId('fleet-management-page');
  for (const name of ['Overview', 'Inventory', 'Remote configuration', 'API']) {
    await expect(tabs.getByRole('tab', { name })).toBeVisible();
  }
});

test('API tab shows the remotecfg base URL', async ({ gotoPage, page }) => {
  await gotoPage('/fleet-management/api-access');
  await expect(page.getByText(/\/api\/plugins\/opslogix-collectorfleetmanager-app\/resources$/).first()).toBeVisible();
});
