import { expect, test } from '@playwright/test';

import { ensureWorkerRunning, field, openDispatch, sendDocument, uniqueTitle } from './console';

/** J5 against the real local model (E2E_LIVE_LLM=1). A small model may answer in the wrong shape: then the failure shows. */
test('a real model explains an incident, or the failure is shown', async ({ page }) => {
  test.setTimeout(300_000);
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J5 live');
  const row = await sendDocument(page, title, ['partnerBusy']);
  await expect(field(row, 'status')).toHaveText('delivered');
  await openDispatch(page, title);
  await page.getByRole('button', { name: 'Explain this incident' }).click();
  await expect(
    page.getByRole('article', { name: 'Explanation' }).or(page.getByText('The model did not help this time')),
  ).toBeVisible({ timeout: 240_000 });
});
