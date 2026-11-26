import { mkdirSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, signIn } from './helpers/auth';

/**
 * Screenshots of a dashboard (the doctor's by default), for before/after comparisons (docs/screenshots/). Opt-in:
 *
 *   $env:SHOT_LABEL = 'before'   (or 'after');  pnpm test:e2e tests/e2e/dashboard-shots.spec.ts
 *
 * Without SHOT_LABEL the test is skipped, so the normal suite never writes files.
 */
const label = process.env['SHOT_LABEL'];
// Which seeded account to look at: doctorKarim (default) or receptionAmal.
const account = (process.env['SHOT_ACCOUNT'] ?? 'doctorKarim') as keyof typeof ACCOUNTS;
const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 800 },
] as const;

test('dashboard screenshots', async ({ page }) => {
  test.skip(!label, 'Set SHOT_LABEL=before or after to take the screenshots');
  mkdirSync('docs/screenshots', { recursive: true });

  await signIn(page, ACCOUNTS[account]);
  // A development server compiles the page on the first visit: allow for it.
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`), { timeout: 90_000 });

  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.goto(`/fr/w/${CLINICS.amal}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible({ timeout: 60_000 });
    // The panels stream in behind placeholders: wait for all of them.
    await expect(page.locator('main#main [aria-busy="true"]')).toHaveCount(0);
    await page.screenshot({ path: `docs/screenshots/dashboard-${label}${account === 'doctorKarim' ? '' : `-${account}`}-${size.width}.png`, fullPage: true });
  }
});
