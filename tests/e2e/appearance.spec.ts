import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors } from './helpers/db';

/**
 * Preferences (open to every role, in the menu): theme and language are the signed-in person's,
 * applied at once and remembered on the device (cookie), not clinic settings.
 */
const OWNER = ACCOUNTS.ownerRiad;
test.beforeEach(() => removeMfaFactors(OWNER));
test.afterEach(() => removeMfaFactors(OWNER));

test('the theme and the language are chosen in Preferences and survive a reload', async ({ page }) => {
  await signIn(page, OWNER);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));

  await page.goto(`/fr/w/${CLINICS.riad}/preferences`);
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
  await expect(page).toHaveURL(new RegExp(`/ar/w/${CLINICS.riad}/preferences$`));
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('radio', { name: 'العربية' })).toBeChecked();

  // Back to the defaults for the other tests of this machine.
  await page.goto(`/fr/w/${CLINICS.riad}/preferences`);
  await page.getByRole('group', { name: 'Thème' }).getByText('Clair', { exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});

test('a receptionist, who manages nothing of the clinic profile, still has Preferences', async ({ page }) => {
  await signIn(page, ACCOUNTS.receptionRiad);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));
  const menu = page.getByRole('navigation', { name: 'Navigation principale' });
  await menu.getByRole('link', { name: 'Préférences', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}/preferences$`));
  await page.getByRole('group', { name: 'Thème' }).getByText('Sombre', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('group', { name: 'Thème' }).getByText('Clair', { exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
});
