import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors } from './helpers/db';

/**
 * Settings > Appearance: theme and language are the signed-in person's, applied at once and
 * remembered on the device (cookie), not clinic settings.
 */
const OWNER = ACCOUNTS.ownerRiad;
test.beforeEach(() => removeMfaFactors(OWNER));
test.afterEach(() => removeMfaFactors(OWNER));

test('the theme and the language are chosen in Settings and survive a reload', async ({ page }) => {
  await signIn(page, OWNER);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));

  await page.goto(`/fr/w/${CLINICS.riad}/settings`);
  await expect(page.getByRole('heading', { name: 'Apparence' })).toBeVisible();
  const section = page.getByRole('group', { name: 'Thème' });
  await expect(section.getByRole('radio', { name: 'Clair' })).toBeChecked();

  await section.getByText('Sombre', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(section.getByRole('radio', { name: 'Sombre' })).toBeChecked();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'Sombre' })).toBeChecked();

  await page.getByRole('group', { name: 'Langue' }).getByText('العربية', { exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/ar/w/${CLINICS.riad}/settings$`));
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'العربية' })).toBeChecked();

  // Back to the defaults for the other tests of this machine.
  await page.goto(`/fr/w/${CLINICS.riad}/settings`);
  await page.getByRole('group', { name: 'Thème' }).getByText('Clair', { exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});
