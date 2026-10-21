import { expect, test } from '@playwright/test';

import { dispatchEvents, ensureWorkerRunning, field, openDispatch, sendDocument, uniqueTitle } from './console';

/** J1: the same signed webhook arrives twice; the partner processes it once. */
test('a duplicate webhook is processed once', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J1');
  const row = await sendDocument(page, title, ['duplicateWebhook']);
  await expect(field(row, 'status')).toHaveText('delivered');

  // The partner's inbox has one entry for it, not two.
  await expect(page.getByRole('list', { name: 'Partner inbox' }).getByText(title)).toHaveCount(1);

  // The X-ray shows both deliveries reaching the partner endpoint (background work, visible to all).
  const rail = page.getByRole('complementary', { name: 'X-ray' });
  await expect(rail.getByText('POST /api/hooks/partner/webhooks').nth(1)).toBeVisible();

  await openDispatch(page, title);
  const delivered = dispatchEvents(page).locator('[data-journal-type="WebhookDelivered"]');
  await expect(delivered).toHaveCount(2);
  await expect(delivered.nth(0)).toContainText('webhook copy 1 processed');
  await expect(delivered.nth(1)).toContainText('webhook copy 2 answered from the receipt: processed once');
});
