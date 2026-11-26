import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors, withDb } from './helpers/db';

/**
 * User management by the platform (migration 0045), on a seeded receptionist of the Riad clinic:
 * block the sign-in (the person can no longer sign in), allow it again, suspend and reactivate the
 * membership, change the role, and see every action with its reason in the account's history. The
 * account is put back as the seed made it (the audit rows stay: the trail is append-only).
 */
const ADMIN = 'admin@example.test';
const TARGET = ACCOUNTS.receptionRiad;

async function restore(): Promise<void> {
  await removeMfaFactors(ADMIN);
  await withDb(async (db) => {
    await db.query('update auth.users set banned_until = null where email = $1', [TARGET]);
    await db.query(
      `update public.clinic_members set status = 'active', role = 'receptionist'
       where user_id = (select id from auth.users where email = $1) and clinic_id = (select id from public.clinics where slug = $2)`,
      [TARGET, CLINICS.riad]);
  });
}
test.beforeEach(restore);
test.afterEach(restore);

test('the platform admin blocks, suspends and re-roles an account, with reasons in its history', async ({ page, browser }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);

  await page.goto('/fr/platform/users');
  await page.locator('#users-q').fill(TARGET);
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await page.getByRole('link', { name: 'Rachid Accueil' }).click();
  await expect(page).toHaveURL(/\/fr\/platform\/users\/[0-9a-f-]{36}$/);
  const main = page.locator('main#main');
  await expect(main.getByText(TARGET).first()).toBeVisible();

  // Block the sign-in, with a reason: the button stays off until there is one.
  await main.getByRole('button', { name: 'Bloquer la connexion' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog.getByRole('button', { name: 'Bloquer la connexion' })).toBeDisabled();
  await dialog.getByLabel(/Motif/).fill('Compte partagé entre deux personnes');
  await dialog.getByRole('button', { name: 'Bloquer la connexion' }).click();
  await expect(main.getByText('La connexion de ce compte est bloquée')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Rétablir la connexion' })).toBeVisible();

  // The blocked person cannot sign in.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, TARGET);
  await expect(other.getByRole('alert').first()).toBeVisible();
  await expect(other).toHaveURL(/\/fr\/sign-in/);

  // Allow it again.
  await main.getByRole('button', { name: 'Rétablir la connexion' }).click();
  await dialog.getByLabel(/Motif/).fill('Vérifié avec le gérant');
  await dialog.getByRole('button', { name: 'Rétablir la connexion' }).click();
  await expect(main.getByRole('button', { name: 'Bloquer la connexion' })).toBeVisible();

  // Membership: change the role, suspend, reactivate.
  const row = main.getByRole('row').filter({ hasText: 'Centre Médical Démo Riad' });
  await row.getByRole('button', { name: /Changer le rôle dans/ }).click();
  await dialog.getByLabel('Nouveau rôle').selectOption('accountant');
  await dialog.getByLabel(/Motif/).fill('Change de poste');
  await dialog.getByRole('button', { name: 'Changer le rôle' }).click();
  await expect(row.getByText('Comptable')).toBeVisible();

  await row.getByRole('button', { name: /Suspendre dans/ }).click();
  await dialog.getByLabel(/Motif/).fill('Absence prolongée');
  await dialog.getByRole('button', { name: 'Suspendre', exact: true }).click();
  await expect(row.getByText('Suspendu')).toBeVisible();
  await row.getByRole('button', { name: /Réactiver dans/ }).click();
  await dialog.getByLabel(/Motif/).fill('De retour');
  await dialog.getByRole('button', { name: 'Réactiver', exact: true }).click();
  await expect(row.getByText('Actif')).toBeVisible();

  // Everything is in the history, with its reason.
  const history = main.locator('ol');
  for (const text of ['Compte partagé entre deux personnes', 'Vérifié avec le gérant', 'Change de poste', 'Absence prolongée', 'De retour']) {
    await expect(history).toContainText(text);
  }
  await expect(history).toContainText('Rôle : Accueil → Comptable');

  // And in the platform audit trail.
  await page.goto('/fr/platform/audit?entite=user_accounts');
  await expect(page.getByRole('table')).toContainText('user_accounts.role_changed');
});

test('a platform admin cannot be blocked from the user page', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);
  await page.goto('/fr/platform/users?role=platform_admin');
  await page.getByRole('link', { name: /Admin Plateforme|admin@example\.test/ }).first().click();
  await expect(page.locator('main#main').getByText('ne se gère pas depuis cette page')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bloquer la connexion' })).toHaveCount(0);
});
