import { expect, type Browser, type Page } from '@playwright/test';

import { msLeftInStep, totp } from './totp';

/** Seeded accounts (supabase/seed.sql). Local only: the password is published in the seed. */
export const PASSWORD = 'SmartCabin-dev-2026!';

export const ACCOUNTS = {
  receptionRiad: 'reception.riad@example.test',
  doctorSalma: 'dr.salma@example.test',
  ownerRiad: 'owner.riad@example.test',
  receptionAmal: 'reception.amal@example.test',
  doctorKarim: 'dr.karim@example.test',
} as const;

export const CLINICS = {
  riad: 'centre-medical-demo-riad',
  amal: 'cabinet-demo-al-amal',
} as const;

/**
 * Staff sign-in, in French. The fields are found by their labels, which also keeps watch on their
 * accessible names. The Turnstile test widget passes by itself; the button waits for its token.
 */
export async function signIn(page: Page, email: string, password: string = PASSWORD): Promise<void> {
  await page.goto('/fr/sign-in');
  await page.getByLabel(/^Adresse e-mail/).fill(email);
  await page.getByLabel(/^Mot de passe/).fill(password);
  const submit = page.getByRole('button', { name: 'Se connecter' });
  await expect(submit).toBeEnabled({ timeout: 30_000 });
  await submit.click();
}

/** A separate browser session (own cookies) signed in as `email`, landed on its clinic. */
export async function openSession(browser: Browser, email: string, clinic: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  await expect(page).toHaveURL(new RegExp(`/fr/w/${clinic}$`));
  return page;
}

/**
 * Enrolls an authenticator on the MFA page and verifies it, as the person's phone would: the secret
 * printed by the form feeds the same algorithm an authenticator app runs. Expects the page to be /mfa
 * on its first step ("Configurer l'application").
 */
export async function enrollTotp(page: Page): Promise<void> {
  await page.getByRole('button', { name: "Configurer l'application" }).click();
  const secret = (await page.locator('details code').textContent())?.trim();
  expect(secret, 'the enrollment form shows the secret').toBeTruthy();

  // A code is good for its 30 s step (the server also accepts a neighbour): avoid the last seconds.
  if (msLeftInStep() < 4_000) await page.waitForTimeout(msLeftInStep() + 500);
  await page.locator('#mfa-code').fill(totp(secret ?? ''));
  await page.getByRole('button', { name: 'Vérifier' }).click();
}
