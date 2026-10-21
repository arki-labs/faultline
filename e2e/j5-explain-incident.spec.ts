import { expect, test } from '@playwright/test';

import { ensureWorkerRunning, field, openDispatch, sendDocument, uniqueTitle } from './console';

/** J5: the model explains an incident from the journal; the X-ray shows the call and its cost. */
test('explain an incident and draft its timeline', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J5');
  const row = await sendDocument(page, title, ['partnerBusy']);
  await expect(field(row, 'status')).toHaveText('delivered');
  await openDispatch(page, title);

  await page.getByRole('button', { name: 'Explain this incident' }).click();
  await expect(page.getByRole('article', { name: 'Explanation' })).toContainText('Likely cause:');

  await page.getByRole('button', { name: 'Draft a timeline' }).click();
  await expect(page.getByRole('list', { name: 'Drafted timeline' }).getByRole('listitem')).toHaveCount(3);

  const call = page.getByRole('complementary', { name: 'X-ray' }).locator('[data-xray-event="ai.call"]').first();
  await expect(call).toContainText('ai.call ollama/fake-fault:1b');
  await expect(call).toContainText('$0.00 (local)');
});
