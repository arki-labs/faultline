import { expect, test } from '@playwright/test';

import {
  dispatchEvents,
  ensureWorkerRunning,
  field,
  openDispatch,
  sendDocument,
  uniqueTitle,
  workerState,
} from './console';

/** J4: SIGTERM mid-job. The worker finishes the job in flight, then exits. */
test('a graceful stop drains the job in flight', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J4');
  const row = await sendDocument(page, title, ['slowJob']);
  await expect(field(row, 'status')).toHaveText('running');

  await page.getByRole('button', { name: 'Stop worker' }).click();
  await expect(workerState(page)).toHaveText('stopped', { timeout: 60_000 });
  // Delivered by the first attempt, before the worker exited: nothing to recover.
  await expect(field(row, 'status')).toHaveText('delivered');
  await expect(field(row, 'attempts')).toHaveText('1');

  await openDispatch(page, title);
  await expect(dispatchEvents(page).locator('[data-journal-type="ClaimExpired"]')).toHaveCount(0);
});
