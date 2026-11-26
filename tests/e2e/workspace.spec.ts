import { expect, test, type Page } from '@playwright/test';

import { ACCOUNTS, CLINICS, openSession } from './helpers/auth';

/**
 * Moving around the clinic workspace as a receptionist (no MFA needed): every page of the menu
 * answers, with no script error, and none keeps the previous page on screen for long (the freeze
 * that the page placeholders, `loading.tsx`, were added for).
 */

/** The local stack has no Realtime container; its failed WebSocket is expected noise. */
const EXPECTED_NOISE = /realtime|WebSocket/i;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !EXPECTED_NOISE.test(message.text())) errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test('every page of the receptionist menu answers quickly and without errors', async ({ browser }) => {
  const page = await openSession(browser, ACCOUNTS.receptionRiad, CLINICS.riad);
  const errors = watchErrors(page);

  const menu = page.getByRole('navigation', { name: 'Navigation principale' });
  const links = await menu.getByRole('link').evaluateAll((anchors) => anchors.map((a) => ({ href: a.getAttribute('href') ?? '', name: (a.textContent ?? '').trim() })));
  // The receptionist's menu: dashboard, reception, patients, billing, schedules, settings.
  expect(links.length).toBeGreaterThanOrEqual(5);

  for (const link of links) {
    const started = Date.now();
    await menu.getByRole('link', { name: link.name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${link.href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    await expect(page.locator('main#main h1').first(), link.name).toBeVisible();
    // The placeholder is gone once the real page is there.
    await expect(page.locator('main#main [aria-busy="true"]')).toHaveCount(0);
    expect(Date.now() - started, `${link.name} took too long`).toBeLessThan(6_000);
  }

  expect(errors).toEqual([]);
});

test('the receptionist menu has no page that needs a role the receptionist lacks', async ({ browser }) => {
  const page = await openSession(browser, ACCOUNTS.receptionRiad, CLINICS.riad);
  const menu = page.getByRole('navigation', { name: 'Navigation principale' });
  for (const hidden of ['Médecins', 'Équipe', 'Abonnement', 'Analyses']) {
    await expect(menu.getByRole('link', { name: hidden, exact: true })).toHaveCount(0);
  }

  // Typing the address of a page that is not in the menu does not open it.
  await page.goto(`/fr/w/${CLINICS.riad}/doctors`);
  await expect(page.locator('main#main').getByRole('table')).toHaveCount(0);
  await expect(page.locator('main#main')).toBeVisible();
});
