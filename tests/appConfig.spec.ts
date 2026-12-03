import { test, expect } from './fixtures';

test('should be possible to save app configuration', async ({ appConfigPage, page }) => {
  await page.getByRole('textbox', { name: 'Metrics remote_write URL' }).fill('http://prometheus:9090/api/v1/write');
  await page.getByRole('textbox', { name: 'Logs push URL' }).fill('http://loki:3100/loki/api/v1/push');

  const saveResponse = appConfigPage.waitForSettingsResponse();
  await page.getByTestId('cfm-config-save').click();
  await expect(saveResponse).toBeOK();
});
