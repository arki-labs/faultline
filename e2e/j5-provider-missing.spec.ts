import { expect, test } from '@playwright/test';

/** J5 failure case: no model provider. The incident tools say so and invent nothing. */
test('with no provider, the incident page shows the setup screen', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Title').fill('J5 no provider');
  await page.getByRole('button', { name: 'Send document' }).click();
  // No worker runs here: the dispatch is recorded but not queued.
  await page.getByRole('link', { name: 'J5 no provider' }).first().click();
  await expect(page.getByText('Set up a provider')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Explain this incident' })).toHaveCount(0);
});
