import { expect, test, type Page } from '@playwright/test';

import { ACCOUNTS, CLINICS, openSession } from './helpers/auth';

/**
 * The critical path of a clinic day, across two people and two browser sessions:
 *
 *   reception registers a patient → the patient arrives without an appointment (walk-in, ticket)
 *   → the doctor opens the day, starts and ends the consultation from the queue
 *   → reception bills the visit, issues the invoice and takes the payment.
 *
 * It runs in the demo clinic "Centre Médical Démo Riad" (reception.riad, dr.salma), so the busier
 * demo clinic Al Amal stays as it was. Each run creates one patient named "Test E2E<run>", with its
 * appointment, invoice and payment: synthetic rows in the LOCAL database, easy to spot by name.
 */

const base = `/fr/w/${CLINICS.riad}`;

/** The open dialog of the moment (a form dialog or a confirmation). */
const dialogOf = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]').last();

/** A toast is written twice (the visible one and its screen-reader copy): take the first. */
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();

test('a walk-in patient goes from reception to the doctor and to a paid invoice', async ({ browser }) => {
  test.setTimeout(240_000);
  const lastName = `E2E${Date.now().toString(36).toUpperCase().slice(-6)}`;

  const reception = await openSession(browser, ACCOUNTS.receptionRiad, CLINICS.riad);
  const doctor = await openSession(browser, ACCOUNTS.doctorSalma, CLINICS.riad);

  // ── The doctor's day is open, and nothing is left running by an earlier run. ────────────────
  await doctor.goto(`${base}/doctor`);
  const queue = doctor.getByRole('region', { name: "File d'attente" });
  await expect(queue).toBeVisible();
  const leftover = queue.getByRole('button', { name: 'Terminer la consultation' });
  if (await leftover.isVisible()) {
    await leftover.click();
    await toast(doctor, 'Consultation terminée');
  }
  const openDay = queue.getByRole('button', { name: 'Commencer la journée' });
  if (await openDay.isVisible()) {
    await openDay.click();
    await toast(doctor, 'Journée commencée');
  }

  // ── Reception: a new patient file. ───────────────────────────────────────────────────────────
  await reception.goto(`${base}/patients`);
  await reception.getByRole('button', { name: 'Nouveau patient' }).click();
  const patientForm = dialogOf(reception);
  await patientForm.locator('#p-first').fill('Test');
  await patientForm.locator('#p-last').fill(lastName);
  // SMS is the default channel and needs a phone number: this patient is reached by no channel.
  await patientForm.locator('#p-channel').selectOption({ label: 'Aucun' });
  await patientForm.getByLabel(/accepte que la clinique traite/).check();
  await patientForm.getByRole('button', { name: 'Enregistrer le patient' }).click();
  await toast(reception, /Patient enregistré — dossier/);

  // ── Reception: the patient arrives without an appointment and gets a ticket. ────────────────
  await reception.goto(`${base}/reception`);
  await reception.getByRole('button', { name: 'Patient sans rendez-vous' }).click();
  const walkIn = dialogOf(reception);
  await walkIn.locator('#booking-patient').fill(lastName);
  await walkIn.getByRole('button', { name: new RegExp(lastName) }).click();
  await walkIn.locator('#walk-in-service').selectOption({ label: 'Consultation pédiatrique' });
  await walkIn.getByRole('button', { name: "Enregistrer l'arrivée" }).click();
  await toast(reception, /Patient enregistré · ticket n° \d+/);
  await expect(reception.getByText(new RegExp(lastName)).first()).toBeVisible();

  // ── Doctor: the patient is in the queue; start, then end the consultation. ──────────────────
  await doctor.reload();
  const waiting = queue.getByRole('listitem').filter({ hasText: lastName });
  await expect(waiting).toBeVisible();
  await waiting.getByRole('button', { name: /Commencer/ }).click();
  await toast(doctor, 'Consultation commencée');
  const end = queue.getByRole('button', { name: 'Terminer la consultation' });
  await expect(end).toBeVisible();
  await end.click();
  await toast(doctor, 'Consultation terminée');

  // ── Reception: bill the visit. The draft carries the booked service and its price. ──────────
  await reception.goto(`${base}/reception`);
  // In the day list the time opens the appointment (the patient's name is not a link).
  await reception.getByRole('row').filter({ hasText: lastName }).getByRole('link', { name: /ouvrir le rendez-vous/ }).click();
  await expect(reception).toHaveURL(/\/appointments\/[0-9a-f-]{36}$/);
  await reception.getByRole('button', { name: 'Facturer' }).click();
  await expect(reception).toHaveURL(/\/billing\/[0-9a-f-]{36}$/);
  // The issue button is disabled until the draft has a line and a total above zero: the visit's
  // booked service and price came with the draft.
  const issue = reception.getByRole('button', { name: 'Émettre la facture' });
  await expect(issue).toBeEnabled();
  await issue.click();
  await dialogOf(reception).getByRole('button', { name: 'Émettre la facture' }).click();
  await toast(reception, /Facture .+ émise\./);

  // ── Reception: take the payment in full; the invoice is paid. ────────────────────────────────
  await reception.getByRole('button', { name: 'Encaisser' }).click();
  const payment = dialogOf(reception);
  await payment.locator('#payment-method').selectOption({ label: 'Espèces' });
  await payment.getByRole('button', { name: 'Encaisser' }).click();
  await toast(reception, /Encaissement enregistré — reçu/);
  await expect(reception.getByText('Payée', { exact: true }).first()).toBeVisible();

  await reception.context().close();
  await doctor.context().close();
});
