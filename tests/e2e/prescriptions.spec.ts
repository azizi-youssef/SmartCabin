import { expect, test, type Page } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors, withDb } from './helpers/db';

/**
 * Prescriptions (migration 0048), end to end with a doctor of the Al Amal clinic: write a draft, sign it
 * (after the confirmation), open the PDF through a signed link, correct it as a new version, cancel, and
 * see that the document is private (no link, no session, bad signature, another person: refused).
 * The tables are append-only even for the database owner: the test prescriptions are removed in the local
 * database with triggers disabled for that statement.
 */
const DOCTOR = ACCOUNTS.doctorKarim;
const PRESCRIPTION_MARK = `E2E ${Date.now()}`;

test.describe.configure({ mode: 'serial' });

async function cleanup(): Promise<void> {
  await removeMfaFactors(DOCTOR);
  await withDb(async (db) => {
    await db.query('begin');
    await db.query("set local session_replication_role = 'replica'");
    const mine = "select id from public.prescriptions where instructions like 'E2E %' or id in (select prescription_id from public.prescription_items where medication_name like 'E2E %')";
    await db.query(`delete from public.prescription_documents where prescription_id in (${mine})`);
    await db.query(`delete from public.prescription_items where prescription_id in (${mine})`);
    await db.query("delete from public.prescriptions where instructions like 'E2E %'");
    await db.query("delete from private.clinic_counters where counter_key like 'prescription:%' and not exists (select 1 from public.prescriptions)");
    await db.query('commit');
  });
}
test.beforeEach(cleanup);
test.afterEach(cleanup);

async function signedInDoctor(page: Page): Promise<void> {
  await signIn(page, DOCTOR);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`));
}

test('a doctor drafts, signs, prints, corrects and cancels a prescription; the document stays private', async ({ page, browser }) => {
  await signedInDoctor(page);

  // Without a two-step session the prescriptions tab offers to set it up.
  await page.goto(`/fr/w/${CLINICS.amal}/patients`);
  await page.locator('main#main table').getByRole('link').first().click();
  await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
  const patientUrl = page.url();
  await page.getByRole('navigation', { name: 'Dossier du patient' }).getByRole('link', { name: 'Ordonnances' }).click();
  await expect(page.getByText('Vérification en deux étapes requise')).toBeVisible();

  // Enroll, then the tab opens.
  await page.goto('/fr/mfa');
  await enrollTotp(page);
  await expect(page).not.toHaveURL(/\/fr\/mfa$/);
  await page.goto(`${patientUrl}/prescriptions`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Nouvelle ordonnance' }).first().click();
  await expect(page.getByText('Vous restez responsable')).toBeVisible();

  // Signing an incomplete prescription shows what is missing and does not open the confirmation.
  await page.locator('#rx-name-0').fill('E2E Paracétamol');
  await page.getByRole('button', { name: 'Signer', exact: true }).click();
  await expect(page.getByText('Obligatoire pour signer.').first()).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  // Complete it, save the draft, reload: it is kept.
  await page.locator('#rx-strength-0').fill('1 g');
  await page.locator('#rx-dosage-0').fill('1 comprimé');
  await page.locator('#rx-frequency-0').fill('3 fois par jour');
  await page.locator('#rx-duration-0').fill('5 jours');
  await page.locator('#rx-instructions').fill(`${PRESCRIPTION_MARK} Boire beaucoup d’eau`);
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page).toHaveURL(/\/prescriptions\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(page.locator('#rx-name-0')).toHaveValue('E2E Paracétamol');

  // Sign after the confirmation, which says who is responsible.
  await page.getByRole('button', { name: 'Signer', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('sous votre responsabilité de prescripteur');
  await confirm.getByRole('button', { name: 'Signer l’ordonnance' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/ORD-\d{4}-\d{5}/);
  await expect(page.locator('main#main').getByText('Signée').first()).toBeVisible();
  await expect(page.getByText('ne constitue pas une signature électronique qualifiée').first()).toBeVisible();
  const detailUrl = page.url();

  // The PDF opens through a signed, short-lived link.
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Télécharger le PDF' }).click()]);
  const link = popup.url();
  expect(link).toMatch(/\/api\/prescriptions\/[0-9a-f-]{36}\/document\?u=[0-9a-f-]{36}&exp=\d+&sig=[0-9a-f]{64}$/);
  const pdf = await page.context().request.get(link);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect(pdf.headers()['cache-control']).toContain('no-store');
  expect((await pdf.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // ...and refuses everyone else: no session, a changed signature, another person's session.
  const anonymous = await (await browser.newContext()).request.get(link);
  expect(anonymous.status()).toBe(401);
  expect((await page.context().request.get(link.replace(/sig=[0-9a-f]/, 'sig=0'))).status()).toBe(403);
  const other = await (await browser.newContext()).newPage();
  await signIn(other, ACCOUNTS.receptionAmal);
  await expect(other).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`));
  expect((await other.context().request.get(link)).status()).toBe(403);
  const documentId = /prescriptions\/([0-9a-f-]{36})\//.exec(link)?.[1] ?? '';
  expect((await other.context().request.get(`/api/prescriptions/${documentId}/document`)).status()).toBe(403);

  // The reception sees no prescriptions tab on a patient's file.
  await other.goto(patientUrl);
  await expect(other.getByRole('navigation', { name: 'Dossier du patient' })).toHaveCount(0);

  // A correction is a new draft version; the signed one stays valid until the correction is signed.
  await page.goto(detailUrl);
  await page.getByRole('button', { name: 'Corriger (nouvelle version)' }).click();
  await expect(page.getByText(/Correction : version 2/)).toBeVisible();
  await page.locator('#rx-dosage-0').fill('2 comprimés');
  await page.getByRole('button', { name: 'Signer', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Signer l’ordonnance' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/ORD-\d{4}-\d{5}/);
  const versions = page.locator('main#main').getByRole('list').last();
  await expect(versions).toContainText('version 1');
  await expect(versions).toContainText('Annulée');
  await expect(versions).toContainText('Signée');

  // Cancelling needs a reason; the cancelled prescription is flagged.
  await page.getByRole('button', { name: 'Annuler l’ordonnance' }).click();
  const cancel = page.getByRole('alertdialog');
  await expect(cancel.getByRole('button', { name: 'Annuler l’ordonnance' })).toBeDisabled();
  await cancel.getByLabel(/^Motif/).fill('Erreur de patient');
  await cancel.getByRole('button', { name: 'Annuler l’ordonnance' }).click();
  await expect(page.getByText('Ordonnance annulée').first()).toBeVisible();
  await expect(page.getByText('Erreur de patient').first()).toBeVisible();

  // The list shows the history, with statuses.
  await page.goto(`${patientUrl}/prescriptions`);
  const table = page.getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table).toContainText('Annulée');

  // The printable page works in French and in Arabic (right to left), and stamps a cancelled prescription.
  await page.goto(`/fr/print/${CLINICS.amal}/prescriptions/${documentId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Ordonnance' })).toBeVisible();
  await expect(page.locator('main#main')).toContainText('E2E Paracétamol');
  await expect(page.locator('main#main')).toContainText('Annulée');
  await page.goto(`/ar/print/${CLINICS.amal}/prescriptions/${documentId}`);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1, name: 'وصفة طبية' })).toBeVisible();
});

test('a clinic owner who is not a practitioner cannot prescribe', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, ACCOUNTS.ownerRiad);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));
  try {
    await page.goto(`/fr/w/${CLINICS.riad}/patients`);
    await page.locator('main#main table').getByRole('link').first().click();
    await page.getByRole('navigation', { name: 'Dossier du patient' }).getByRole('link', { name: 'Ordonnances' }).click();
    // They may read the history (permission), but the database refuses to draft: no practitioner identity.
    await page.getByRole('link', { name: 'Nouvelle ordonnance' }).first().click();
    await page.locator('#rx-name-0').fill('E2E Interdit');
    await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
    await expect(page.getByText('Votre rôle ne permet pas cette action.').first()).toBeVisible();
  } finally {
    await removeMfaFactors(ACCOUNTS.ownerRiad);
  }
});
