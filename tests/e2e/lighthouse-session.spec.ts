import { writeFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, signIn } from './helpers/auth';

/**
 * Signs in as a seeded account and writes the session cookies as a request-headers file, so that the
 * Lighthouse CLI can audit pages behind the sign-in (`--extra-headers <file>`). Opt-in, local only:
 *
 *   $env:LH_COOKIE_FILE = 'C:\path\headers.json'   (and LH_ACCOUNT = receptionAmal, default doctorKarim)
 *   pnpm test:e2e tests/e2e/lighthouse-session.spec.ts
 *
 * The file holds a live session of a synthetic account: keep it outside the repository and delete it after.
 */
const file = process.env['LH_COOKIE_FILE'];
const account = (process.env['LH_ACCOUNT'] ?? 'doctorKarim') as keyof typeof ACCOUNTS;

test('write the session cookies for Lighthouse', async ({ page }) => {
  test.skip(!file, 'Set LH_COOKIE_FILE to write the headers file');
  await signIn(page, ACCOUNTS[account]);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`));
  const cookies = await page.context().cookies();
  const header = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  writeFileSync(file ?? '', JSON.stringify({ Cookie: header }));
});
