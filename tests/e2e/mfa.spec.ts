import { expect, test } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors } from './helpers/db';

/**
 * Two-step verification (TOTP), played end to end on the local stack. The suite is the phone:
 * it reads the secret that the enrollment form shows and computes the code an authenticator app would.
 *
 * Both accounts have no authenticator in the seed. Each test starts from that state and puts it back
 * (the factor is removed in the local database), so the demo accounts stay as the seed made them.
 */

test.describe.configure({ mode: 'serial' });

test.describe('owner: MFA is required before the workspace (BR-T-06)', () => {
  test.beforeEach(async () => {
    await removeMfaFactors(ACCOUNTS.ownerRiad);
  });
  test.afterEach(async () => {
    await removeMfaFactors(ACCOUNTS.ownerRiad);
  });

  test('an owner is stopped at the MFA page, enrolls, and then reaches the clinic and its doctors page', async ({ page }) => {
    await signIn(page, ACCOUNTS.ownerRiad);
    await expect(page).toHaveURL(/\/fr\/mfa$/);

    // The workspace is closed to this session, even by typing the address.
    await page.goto(`/fr/w/${CLINICS.riad}/doctors`);
    await expect(page).toHaveURL(/\/fr\/mfa$/);

    await enrollTotp(page);
    await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));

    // The owner's menu now has the pages that the receptionist's does not.
    const menu = page.getByRole('navigation', { name: 'Navigation principale' });
    await menu.getByRole('link', { name: 'Médecins', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}/doctors$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Médecins' })).toBeVisible();
    await expect(page.getByRole('table')).toContainText('Salma');
  });
});

test.describe('doctor: the medical record asks for MFA (migration 0039)', () => {
  test.beforeEach(async () => {
    await removeMfaFactors(ACCOUNTS.doctorKarim);
  });
  test.afterEach(async () => {
    await removeMfaFactors(ACCOUNTS.doctorKarim);
  });

  test('without MFA the patient file offers to set it up; with it, the record opens', async ({ page }) => {
    // A doctor needs no MFA to work: sign-in goes straight to the clinic.
    await signIn(page, ACCOUNTS.doctorKarim);
    await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`));

    // The doctor's own patients, and the daily tools, are there without MFA.
    await page.goto(`/fr/w/${CLINICS.amal}/patients`);
    const patientLink = page.locator('main#main table').getByRole('link').first();
    await expect(patientLink).toBeVisible();
    await patientLink.click();
    await expect(page).toHaveURL(/\/patients\/[0-9a-f-]{36}$/);
    const patientFile = new URL(page.url()).pathname;

    // Without MFA: the section explains and offers MFA, and shows no medical content.
    const section = page.getByRole('region', { name: 'Dossier médical' });
    await expect(section).toContainText(/ne s'ouvre qu'après la vérification en deux étapes/);
    await expect(section.getByText('Groupe sanguin')).toHaveCount(0);
    await section.getByRole('link', { name: 'Activer la vérification en deux étapes' }).click();
    await expect(page).toHaveURL(/\/fr\/mfa$/);

    await enrollTotp(page);
    await expect(page).toHaveURL(new RegExp(`/fr/w/${CLINICS.amal}$`));

    // With MFA: the same patient file shows the record, with no invitation left.
    await page.goto(patientFile);
    const opened = page.getByRole('region', { name: 'Dossier médical' });
    await expect(opened.getByText('Groupe sanguin')).toBeVisible();
    await expect(opened.getByText(/ne s'ouvre qu'après/)).toHaveCount(0);
  });
});
