import { expect, test, type Page } from '@playwright/test';

import { enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors } from './helpers/db';

/**
 * Super admin console (migration 0040): the platform admin signs in, is stopped at the MFA page,
 * enrolls, and then reaches the growth figures, the staff accounts, the audit trail and the
 * monitoring counts. Nothing on these pages lists a patient. The authenticator is removed afterwards
 * so the seeded account stays as the seed made it.
 */
const ADMIN = 'admin@example.test';
const EXPECTED_NOISE = /realtime|WebSocket/i;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async () => {
  await removeMfaFactors(ADMIN);
});
test.afterEach(async () => {
  await removeMfaFactors(ADMIN);
});

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !EXPECTED_NOISE.test(message.text())) errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test('the platform admin needs MFA, then sees figures, accounts, audit trail and monitoring', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await page.goto('/fr/platform');
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  // Wait for the verification to finish (the session is now aal2) before opening the console.
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);
  await page.goto('/fr/platform');

  // Growth and revenue figures next to the clinic figures.
  await expect(page.getByRole('heading', { level: 1, name: 'Cliniques' })).toBeVisible();
  const growth = page.getByRole('region', { name: 'Croissance et revenus' });
  await expect(growth).toContainText('Revenu annuel (ARR)');
  await expect(growth).toContainText('Résiliations (30 j)');
  await expect(growth).toContainText('Conversion des essais');
  await expect(growth).toContainText('Nouvelles inscriptions');

  const menu = page.getByRole('navigation', { name: 'Navigation principale' });

  await menu.getByRole('link', { name: 'Gestion des utilisateurs', exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/platform\/users$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Gestion des utilisateurs' })).toBeVisible();
  await expect(page.getByRole('table')).toContainText(ADMIN);
  await page.locator('#users-q').fill('salma');
  await page.getByRole('button', { name: 'Appliquer' }).click();
  await expect(page).toHaveURL(/q=salma/);
  await expect(page.getByRole('table')).toContainText('dr.salma@example.test');
  await expect(page.getByRole('table')).not.toContainText('reception.riad@example.test');

  await menu.getByRole('link', { name: "Journal d'audit", exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/platform\/audit$/);
  await expect(page.getByRole('heading', { level: 1, name: "Journal d'audit" })).toBeVisible();
  const audit = page.getByRole('table');
  await expect(audit).toContainText('clinics.');
  // Organization resources only: never a patient, appointment, invoice or medical record.
  await expect(audit).not.toContainText(/patients\.|appointments\.|invoices\.|patient_medical/);
  await page.goto('/fr/platform/audit?entite=patients');
  await expect(page.getByLabel('Ressource')).toHaveValue('');

  await menu.getByRole('link', { name: 'Supervision', exact: true }).click();
  await expect(page).toHaveURL(/\/fr\/platform\/monitoring$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Supervision' })).toBeVisible();
  await expect(page.getByText('Taille de la base')).toBeVisible();
  await expect(page.getByText('Envoyés (24 h)')).toBeVisible();

  expect(errors).toEqual([]);
});

test('a clinic owner cannot reach the platform pages', async ({ page }) => {
  await signIn(page, 'owner.riad@example.test');
  // Sign-in is done when the owner is sent to the MFA page; only then is the session there to be refused.
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  for (const path of ['users', 'audit', 'monitoring']) {
    await page.goto(`/fr/platform/${path}`);
    await expect(page.getByText('Réservé aux administrateurs de la plateforme', { exact: false }).first()).toBeVisible();
  }
});
