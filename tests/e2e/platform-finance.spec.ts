import { expect, test } from '@playwright/test';

import { enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors, withDb } from './helpers/db';

/**
 * Platform finance (migration 0041): a platform admin records a subscription payment, refunds part
 * of it, and exports the list as CSV. Anonymous callers get no CSV. The payments table is append-only
 * even for the database owner, so the test rows are removed in the local database with triggers
 * disabled for that one statement (session_replication_role), by their reference prefix.
 */
const ADMIN = 'admin@example.test';
const PREFIX = 'E2E-';
const REFERENCE = `${PREFIX}${Date.now()}`;

test.describe.configure({ mode: 'serial' });

async function cleanup(): Promise<void> {
  await removeMfaFactors(ADMIN);
  await withDb(async (db) => {
    await db.query('begin');
    await db.query("set local session_replication_role = 'replica'");
    await db.query(
      `delete from public.subscription_payments
       where reference like $1 or refund_of in (select id from public.subscription_payments where reference like $1)`,
      [`${PREFIX}%`]);
    await db.query('commit');
  });
}
test.beforeEach(cleanup);
test.afterEach(cleanup);

test('a platform admin records a payment, refunds part of it and exports the CSV', async ({ page, request }) => {
  // No session, no export.
  const anonymous = await request.get('/api/platform/payments');
  expect(anonymous.status()).toBe(403);
  expect(await anonymous.text()).not.toContain('clinique');

  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);
  await page.goto('/fr/platform/finance');
  await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();

  // Record a payment of 400 MAD for the first clinic of the list.
  await page.getByRole('button', { name: 'Enregistrer un paiement' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Clinique').selectOption({ index: 1 });
  await dialog.getByLabel(/Montant/).fill('400,50');
  await dialog.getByLabel('Référence').fill(REFERENCE);
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(dialog).toBeHidden();

  const table = page.getByRole('table');
  const row = table.getByRole('row').filter({ hasText: REFERENCE });
  await expect(row).toContainText('Paiement');
  await expect(row).toContainText(/400,50/);

  // The same reference for the same clinic is refused.
  await page.getByRole('button', { name: 'Enregistrer un paiement' }).click();
  await dialog.getByLabel('Clinique').selectOption({ index: 1 });
  await dialog.getByLabel(/Montant/).fill('10');
  await dialog.getByLabel('Référence').fill(REFERENCE.toLowerCase());
  await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(dialog.getByText('Cette référence est déjà enregistrée')).toBeVisible();
  await dialog.getByRole('button', { name: 'Annuler' }).click();

  // Partial refund, more than the rest refused, then the rest.
  await row.getByRole('button', { name: /Rembourser le paiement/ }).click();
  const confirm = page.getByRole('alertdialog');
  await confirm.getByLabel(/Montant à rembourser/).fill('500');
  await confirm.getByLabel('Motif du remboursement').fill('Test automatique');
  await confirm.getByRole('button', { name: 'Rembourser', exact: true }).click();
  await expect(confirm.getByText(/dépasse le montant restant/)).toBeVisible();
  await confirm.getByLabel(/Montant à rembourser/).fill('100');
  await confirm.getByRole('button', { name: 'Rembourser', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(table.getByRole('row').filter({ hasText: 'Remboursement' }).first()).toContainText(/100,00/);
  await expect(row).toContainText(/dont 100,00/);

  // CSV: same session, same filters; the reference and the signed refund are there.
  const csv = await page.request.get(`/api/platform/payments?q=${REFERENCE}`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(csv.headers()['content-disposition']).toContain('attachment');
  const body = await csv.text();
  expect(body.split('\r\n')[0]).toContain('montant_mad');
  expect(body).toContain(REFERENCE);
  expect(body).toContain('400.50');
  // A refund carries no reference of its own: it is found by its type, with its note and a negative amount.
  const refunds = await (await page.request.get('/api/platform/payments?type=refund')).text();
  expect(refunds).toContain('-100.00');
  expect(refunds).toContain('Test automatique');
});

test('a clinic owner cannot export the platform payments', async ({ page }) => {
  await signIn(page, 'owner.riad@example.test');
  const response = await page.request.get('/api/platform/payments');
  expect(response.status()).toBe(403);
});
