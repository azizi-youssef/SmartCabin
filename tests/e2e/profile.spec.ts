import { expect, test } from '@playwright/test';

import { enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors, withDb } from './helpers/db';

/**
 * Super admin profile (/platform/profile): the administrator edits their own name, phone and e-mail
 * language; the change is in the database; an invalid phone is refused. The seeded profile is put back.
 */
const ADMIN = 'admin@example.test';

async function restore(): Promise<void> {
  await removeMfaFactors(ADMIN);
  await withDb((db) => db.query(
    "update public.user_profiles set full_name = 'Admin Plateforme', phone_e164 = null, locale = 'fr' where id = (select id from auth.users where email = $1)", [ADMIN]));
}
test.beforeEach(restore);
test.afterEach(restore);

test('the platform admin edits their own profile', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);

  await page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Mon profil', exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/platform\/profile$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Mon profil' })).toBeVisible();
  await expect(page.getByLabel('Adresse e-mail')).toHaveValue(ADMIN);
  await expect(page.getByLabel(/^Nom affiché/)).toHaveValue('Admin Plateforme');
  await expect(page.getByText('Session vérifiée')).toBeVisible();

  const save = page.getByRole('button', { name: 'Enregistrer' });
  await expect(save).toBeDisabled();
  await page.getByLabel(/^Nom affiché/).fill('Amina Bennani');
  await page.getByLabel('Téléphone').fill('06 12 34 56 78');
  await page.getByLabel('Langue des e-mails').selectOption('ar');
  await save.click();
  await expect(page.getByText('Profil enregistré').first()).toBeVisible();

  const row = await withDb(async (db) => (await db.query<{ full_name: string; phone_e164: string; locale: string }>(
    'select full_name, phone_e164, locale from public.user_profiles where id = (select id from auth.users where email = $1)', [ADMIN])).rows[0]);
  expect(row).toEqual({ full_name: 'Amina Bennani', phone_e164: '+212612345678', locale: 'ar' });
  await page.reload();
  await expect(page.getByLabel(/^Nom affiché/)).toHaveValue('Amina Bennani');

  // An invalid phone keeps the button off.
  await page.getByLabel('Téléphone').fill('123');
  await expect(save).toBeDisabled();
});
