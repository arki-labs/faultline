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

/** J3: SIGKILL mid-job. The claim expires and the restarted worker runs the job again. */
test('a killed worker’s job is recovered after restart', async ({ page }) => {
  await ensureWorkerRunning(page);
  const title = uniqueTitle('J3');
  const row = await sendDocument(page, title, ['slowJob']);
  await expect(field(row, 'status')).toHaveText('running');

  await page.getByRole('button', { name: 'Kill worker' }).click();
  await expect(workerState(page)).toHaveText('killed');
  await page.getByRole('button', { name: 'Start worker' }).click();
  await expect(workerState(page)).toHaveText('running', { timeout: 60_000 });

  await expect(field(row, 'status')).toHaveText('delivered', { timeout: 60_000 });
  await expect(field(row, 'attempts')).toHaveText('2');

  await openDispatch(page, title);
  const events = dispatchEvents(page);
  await expect(events.locator('[data-journal-type="AttemptStarted"]')).toHaveCount(2);
  await expect(events.locator('[data-journal-type="ClaimExpired"]')).toContainText("attempt 1's claim expired");
});
