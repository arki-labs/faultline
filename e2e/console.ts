import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

import type { ChaosFlag } from '../backend/src/chaos';

const CHAOS_LABEL: Record<ChaosFlag, string> = {
  slowJob: 'Slow job (4 s)',
  duplicateWebhook: 'Deliver the webhook twice',
  partnerBusy: 'Partner busy',
  partnerRefuses: 'Partner refuses',
  workerThrows: 'Job throws',
  webhookTimeout: 'Webhook timeout',
  mailRejected: 'Mail rejected',
  mailUncertain: 'Mail uncertain',
};

/** A title no other test uses, so its row and its outside-world entries are easy to find. */
export const uniqueTitle = (journey: string) => `${journey} ${Date.now().toString(36)}`;

export const workerState = (page: Page) => page.getByTestId('worker-state');

/** Start the worker if a journey before this one left it stopped. */
export async function ensureWorkerRunning(page: Page): Promise<void> {
  await page.goto('/');
  await expect(workerState(page)).not.toHaveText('unknown');
  if ((await workerState(page).textContent()) !== 'running') {
    await page.getByRole('button', { name: 'Start worker' }).click();
  }
  await expect(workerState(page)).toHaveText('running', { timeout: 60_000 });
}

/** Send a document with these chaos switches on. Returns its row in the dispatch table. */
export async function sendDocument(page: Page, title: string, chaos: readonly ChaosFlag[]): Promise<Locator> {
  await page.getByLabel('Title').fill(title);
  for (const flag of chaos) await page.getByLabel(CHAOS_LABEL[flag]).check();
  await page.getByRole('button', { name: 'Send document' }).click();
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toBeVisible();
  return row;
}

export const field = (row: Locator, name: 'status' | 'mail' | 'webhook' | 'attempts') =>
  row.locator(`[data-field="${name}"]`);

/** Open the dispatch page from its row. */
export async function openDispatch(page: Page, title: string): Promise<void> {
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

export const dispatchEvents = (page: Page) => page.getByRole('list', { name: 'Dispatch events' });
