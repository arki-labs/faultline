import { expect, test } from '@playwright/test';

import { dispatchEvents, ensureWorkerRunning, field, openDispatch, sendDocument, uniqueTitle } from './console';

/** J2: the provider takes the mail but its answer is lost. Shown as uncertain, never resent, then reconciled. */
test('an uncertain mail is shown as uncertain and not retried blindly', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J2');
  const row = await sendDocument(page, title, ['mailUncertain']);
  await expect(field(row, 'status')).toHaveText('partial');

  await openDispatch(page, title);
  const events = dispatchEvents(page);
  await expect(events.locator('[data-journal-type="MailUncertain"]')).toHaveCount(1);
  // The schedule asks the provider by the idempotency key, and finds the mail.
  await expect(events.locator('[data-journal-type="MailReconciled"]')).toContainText('"found":true', {
    timeout: 30_000,
  });
  await expect(page.getByText('mail: sent')).toBeVisible();

  // One mail at the provider: nothing sent it a second time.
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Mail provider outbox' }).getByText(`Document: ${title}`)).toHaveCount(1);
});

/** J2 failure case: a rejected mail is surely not sent, and is not retried either. */
test('a rejected mail is shown as rejected', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J2 reject');
  const row = await sendDocument(page, title, ['mailRejected']);
  await expect(field(row, 'mail')).toHaveText('rejected');
  await expect(page.getByRole('list', { name: 'Mail provider outbox' }).getByText(`Document: ${title}`)).toHaveCount(0);
});
