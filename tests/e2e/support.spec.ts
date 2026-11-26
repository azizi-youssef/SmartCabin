import { expect, test, type Browser, type Page } from '@playwright/test';

import { ACCOUNTS, CLINICS, enrollTotp, signIn } from './helpers/auth';
import { removeMfaFactors, withDb } from './helpers/db';

/**
 * Support center (migration 0042), played by two people at once: a clinic owner opens a ticket, a
 * platform admin takes it, answers, leaves an internal note and resolves it; the owner sees the
 * answer and not the note, and a reply reopens the ticket. The tables are append-only even for the
 * database owner, so the test tickets are removed in the local database with triggers disabled for
 * that one statement, by their subject prefix.
 */
const ADMIN = 'admin@example.test';
const OWNER = ACCOUNTS.ownerRiad;
const SUBJECT = `E2E ${Date.now()} facture bloquée`;
const NOTE = 'Note interne : vérifier le virement du mois dernier';

test.describe.configure({ mode: 'serial' });

async function cleanup(): Promise<void> {
  await removeMfaFactors(ADMIN);
  await removeMfaFactors(OWNER);
  await withDb(async (db) => {
    await db.query('begin');
    await db.query("set local session_replication_role = 'replica'");
    const ids = "select id from public.support_tickets where subject like 'E2E %'";
    await db.query(`delete from public.support_ticket_events where ticket_id in (${ids})`);
    await db.query(`delete from public.support_messages where ticket_id in (${ids})`);
    await db.query("delete from public.support_tickets where subject like 'E2E %'");
    await db.query('commit');
  });
}
test.beforeEach(cleanup);
test.afterEach(cleanup);

async function enrolled(browser: Browser, email: string, landing: RegExp): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email);
  await expect(page).toHaveURL(/\/fr\/mfa$/);
  await enrollTotp(page);
  await expect(page).toHaveURL(landing);
  return page;
}

test('a clinic opens a ticket, the platform handles it, and the clinic never sees the internal note', async ({ browser }) => {
  const owner = await enrolled(browser, OWNER, new RegExp(`/fr/w/${CLINICS.riad}$`));
  const admin = await enrolled(browser, ADMIN, /^(?!.*\/mfa$).*/);

  // Clinic: open a ticket from the Support page (the form warns about patient data).
  await owner.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Support', exact: true }).click();
  await expect(owner).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}/support$`));
  await owner.getByRole('button', { name: 'Nouvelle demande' }).click();
  const dialog = owner.getByRole('dialog');
  await expect(dialog.getByText(/N’indiquez aucune donnée de patient/)).toBeVisible();
  await dialog.getByLabel('Sujet').fill(SUBJECT);
  await dialog.getByLabel('Catégorie').selectOption('billing');
  await dialog.getByLabel('Message').fill('Bonjour, impossible de générer la facture du jour.');
  await dialog.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(owner).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}/support/[0-9a-f-]{36}$`));
  await expect(owner.getByRole('heading', { level: 1, name: SUBJECT })).toBeVisible();
  await expect(owner.locator('main#main').getByText('Reçue')).toBeVisible();

  // Platform: find it, take it, mark it urgent, answer, and leave an internal note.
  await admin.goto('/fr/platform/support');
  await admin.locator('#sup-q').fill(SUBJECT);
  await admin.getByRole('button', { name: 'Appliquer' }).click();
  await admin.getByRole('link', { name: SUBJECT }).click();
  await expect(admin.getByRole('heading', { level: 1, name: SUBJECT })).toBeVisible();
  await admin.getByRole('button', { name: 'Me l’assigner' }).click();
  await admin.getByLabel('Priorité').selectOption('urgent');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Ticket mis à jour').first()).toBeVisible();
  await admin.getByLabel('Votre réponse').fill('Nous regardons cela, pouvez-vous réessayer ?');
  await admin.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(admin.getByText('Réponse envoyée').first()).toBeVisible();
  await admin.getByLabel('Note interne (invisible pour la clinique)').check();
  await admin.getByLabel('Note interne', { exact: true }).fill(NOTE);
  await admin.getByRole('button', { name: 'Ajouter la note' }).click();
  await expect(admin.locator('main#main').getByText(NOTE)).toBeVisible();
  const history = admin.getByRole('region', { name: 'Historique' });
  await expect(history).toContainText('Statut : Ouvert → En attente de la clinique');
  await expect(history).toContainText('Priorité : Normale → Urgente');

  // Clinic: sees the answer, in its own wording, and neither the note nor the priority.
  await owner.reload();
  await expect(owner.locator('main#main').getByText('Nous regardons cela, pouvez-vous réessayer ?')).toBeVisible();
  await expect(owner.locator('main#main').getByText('Réponse de SmartCabin')).toBeVisible();
  await expect(owner.locator('main#main').getByText('Équipe SmartCabin')).toBeVisible();
  const clinicHtml = await owner.content();
  expect(clinicHtml).not.toContain('vérifier le virement');
  // The page ships the whole message dictionary, so look at what is shown, not at the markup.
  const shown = await owner.locator('main#main').innerText();
  expect(shown).not.toMatch(/Urgente|Note interne|Priorité/);

  // The clinic answers: the ticket is open again for the platform.
  await owner.getByLabel('Votre réponse').fill('Ça fonctionne maintenant, merci.');
  await owner.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(owner.locator('main#main').getByText('Ça fonctionne maintenant, merci.')).toBeVisible();
  await admin.reload();
  await expect(admin.getByLabel('Statut')).toHaveValue('open');

  // Resolve, then close: a closed ticket accepts no reply.
  await admin.getByLabel('Statut').selectOption('resolved');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText('Ticket mis à jour').first()).toBeVisible();
  await admin.reload();
  await admin.getByLabel('Statut').selectOption('closed');
  await admin.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(admin.getByText(/Ce ticket est clôturé/).first()).toBeVisible();
  await owner.reload();
  await expect(owner.locator('main#main').getByText('Cette demande est clôturée.')).toBeVisible();
  await expect(owner.getByLabel('Votre réponse')).toHaveCount(0);
});

test('a receptionist has no support page, and a doctor cannot open the platform one', async ({ browser }) => {
  const reception = await (await browser.newContext()).newPage();
  await signIn(reception, ACCOUNTS.receptionRiad);
  await expect(reception).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));
  await expect(reception.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Support', exact: true })).toHaveCount(0);
  await reception.goto(`/fr/w/${CLINICS.riad}/support`);
  await expect(reception.getByText(/accès|autorisé|droit/i).first()).toBeVisible();

  // A clinic's doctor, in a session of their own, cannot open the platform's page either.
  const doctor = await (await browser.newContext()).newPage();
  await signIn(doctor, ACCOUNTS.doctorSalma);
  await expect(doctor).toHaveURL(new RegExp(`/fr/w/${CLINICS.riad}$`));
  await doctor.goto('/fr/platform/support');
  await expect(doctor.getByText('Réservé aux administrateurs de la plateforme', { exact: false }).first()).toBeVisible();
});
