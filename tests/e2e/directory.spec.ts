import { expect, test, type Page } from '@playwright/test';

/**
 * The public doctor directory (/medecins): how it uses the width of the screen, in French and in Arabic,
 * and how its search, filters, tags and cards behave. Runs against the demo data of the local seed
 * (three listed doctors in two clinics).
 */

const SIZES = [
  { name: '1440×900 desktop', width: 1440, height: 900, columns: 3 },
  { name: '1280×800 laptop', width: 1280, height: 800, columns: 3 },
  { name: '768×1024 tablet', width: 768, height: 1024, columns: 2 },
  { name: '390×844 mobile', width: 390, height: 844, columns: 1 },
  { name: '360×800 small mobile', width: 360, height: 800, columns: 1 },
] as const;

const MAX_WIDTH = 1280;

const widthOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => Math.round(el.getBoundingClientRect().width));

for (const locale of ['fr', 'ar'] as const) {
  test.describe(`layout in ${locale}`, () => {
    for (const size of SIZES) {
      test(`${size.name}: one aligned container, ${size.columns} column(s), no horizontal scroll`, async ({ page }) => {
        await page.setViewportSize({ width: size.width, height: size.height });
        // Sorted by name: one list, so the grid shows its real column count.
        await page.goto(`/${locale}/medecins?tri=nom`);
        await expect(page.locator('main#main h1')).toHaveCount(1);
        await expect(page.locator('article').first()).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');

        // Header, hero and content share one width: the viewport up to 1280 px (it was 1024 px).
        const expected = Math.min(size.width, MAX_WIDTH);
        for (const [part, selector] of [
          ['header', 'header > div'],
          ['hero', 'section[aria-labelledby="directory-title"] > div'],
          ['content', 'main#main > div:last-child'],
        ] as const) {
          expect(await widthOf(page, selector), `${part} width`).toBe(expected);
        }

        const columns = await page.locator('main#main ul.grid').first().evaluate((ul) => getComputedStyle(ul).gridTemplateColumns.split(' ').length);
        expect(columns, 'grid columns').toBe(size.columns);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
      });
    }
  });
}

test.describe('search, filters and tags', () => {
  test('below md the filters are behind a button that says how many are set, and a keyboard opens it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/fr/medecins?ville=Nador&prix=500');
    const toggle = page.getByRole('button', { name: /^Filtres/ });
    const panel = page.locator('#directory-filters');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toContainText('2');
    await expect(panel).toBeHidden();

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();
    // The choices made are still selected, and every field has its label.
    await expect(page.getByLabel('Ville', { exact: true })).toHaveValue('Nador');
    await expect(page.getByLabel('Tarif', { exact: true })).toHaveValue('500');
    await expect(page.getByLabel('Cabinet', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Disponibilité', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Trier par', { exact: true })).toBeVisible();

    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();
  });

  test('from md the five filters are always shown, with no toggle', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/fr/medecins');
    await expect(page.getByRole('button', { name: /^Filtres/ })).toBeHidden();
    for (const label of ['Ville', 'Cabinet', 'Disponibilité', 'Tarif', 'Trier par']) {
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    }
  });

  test('every filter set is a tag that removes only itself, and one link clears them all', async ({ page }) => {
    await page.goto('/fr/medecins?ville=Nador&prix=500&dispo=14&tri=nom');
    const tags = page.getByRole('group', { name: 'Filtres actifs' });
    await expect(tags.getByRole('link', { name: /Retirer le filtre : Ville : Nador/ })).toBeVisible();
    await expect(tags.getByRole('link', { name: /Retirer le filtre : Tarif/ })).toBeVisible();
    await expect(tags.getByRole('link', { name: /Retirer le filtre : Disponibilité/ })).toBeVisible();

    await tags.getByRole('link', { name: /Retirer le filtre : Ville/ }).click();
    await expect(page).toHaveURL(/\/fr\/medecins\?prix=500&dispo=14&tri=nom$/);

    await page.getByRole('group', { name: 'Filtres actifs' }).getByRole('link', { name: 'Effacer la recherche et les filtres' }).click();
    await expect(page).toHaveURL(/\/fr\/medecins$/);
    await expect(page.getByRole('group', { name: 'Filtres actifs' })).toHaveCount(0);
  });

  test('each filter of the panel, chosen on screen, reaches the address bar and becomes a tag', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/fr/medecins');
    await page.getByLabel('Ville', { exact: true }).selectOption('Nador');
    await page.getByLabel('Cabinet', { exact: true }).selectOption({ index: 1 });
    await page.getByLabel('Disponibilité', { exact: true }).selectOption('14');
    await page.getByLabel('Tarif', { exact: true }).selectOption('500');
    await page.getByLabel('Trier par', { exact: true }).selectOption('nom');
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();

    await expect(page).toHaveURL(/ville=Nador/);
    for (const param of ['cabinet=', 'dispo=14', 'prix=500', 'tri=nom']) await expect(page).toHaveURL(new RegExp(param));
    const tags = page.getByRole('group', { name: 'Filtres actifs' });
    for (const label of ['Ville', 'Cabinet', 'Disponibilité', 'Tarif']) {
      await expect(tags.getByRole('link', { name: new RegExp(`Retirer le filtre : ${label} :`) })).toBeVisible();
    }
    // After the search the panel still shows what was chosen.
    await expect(page.getByLabel('Ville', { exact: true })).toHaveValue('Nador');
    await expect(page.getByLabel('Trier par', { exact: true })).toHaveValue('nom');
  });

  test('the specialty links filter, keep the other filters and show their tag', async ({ page }) => {
    await page.goto('/fr/medecins?ville=Nador&tri=nom');
    await page.getByRole('navigation', { name: 'Spécialités' }).getByRole('link', { name: /^Cardiologie/ }).click();
    await expect(page).toHaveURL(/specialite=cardiology/);
    await expect(page).toHaveURL(/ville=Nador/);
    await expect(page.getByRole('navigation', { name: 'Spécialités' }).getByRole('link', { name: /^Cardiologie/ })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('group', { name: 'Filtres actifs' }).getByRole('link', { name: /Spécialité : Cardiologie/ })).toBeVisible();
    await expect(page.locator('article')).toHaveCount(1);
  });

  test('a search with no match says so, and the reset brings the doctors back', async ({ page }) => {
    await page.goto('/fr/medecins');
    await page.getByRole('searchbox', { name: 'Rechercher un médecin' }).fill('zzzz-personne');
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(page).toHaveURL(/q=zzzz-personne/);
    await expect(page.getByText('Aucun médecin ne correspond à votre recherche')).toBeVisible();

    await page.getByRole('status').getByRole('link', { name: 'Effacer la recherche et les filtres' }).click();
    await expect(page).toHaveURL(/\/fr\/medecins$/);
    await expect(page.locator('article').first()).toBeVisible();
  });

  test('a search finds a doctor by name and keeps the search words in the address bar', async ({ page }) => {
    await page.goto('/fr/medecins');
    await page.getByRole('searchbox', { name: 'Rechercher un médecin' }).fill('Karim');
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await expect(page).toHaveURL(/q=Karim/);
    await expect(page.locator('article')).toHaveCount(1);
    await expect(page.locator('article').first()).toContainText('Karim');
  });
});

test.describe('doctor cards', () => {
  test('show only what the data holds, and both actions lead where they say', async ({ page }) => {
    await page.goto('/fr/medecins?tri=nom');
    const card = page.locator('article').first();
    await expect(card.getByRole('heading', { level: 3 })).toBeVisible();
    await expect(card).toContainText('À partir de');
    // Nothing invented: no rating, review or certification.
    await expect(card).not.toContainText(/avis|note \d|★|certifi/i);

    const profile = card.getByRole('link', { name: /Voir le profil/ });
    const booking = card.getByRole('link', { name: /Prendre rendez-vous|Voir le cabinet/ });
    await expect(profile).toHaveAttribute('href', /\/fr\/medecins\/[0-9a-f-]{36}$/);
    await expect(booking).toHaveAttribute('href', /\/fr\/c\/[a-z0-9-]+\?medecin=[0-9a-f-]{36}$/);
    // Both are comfortable touch targets.
    for (const link of [profile, booking]) {
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
    }

    await profile.click();
    await expect(page).toHaveURL(/\/fr\/medecins\/[0-9a-f-]{36}$/);
    // The profile page shares the header's container: their edges line up.
    const header = await page.locator('header > div').first().boundingBox();
    const main = await page.locator('main#main').boundingBox();
    expect(Math.round(main?.x ?? -1)).toBe(Math.round(header?.x ?? -2));
    expect(Math.round(main?.width ?? -1)).toBe(Math.round(header?.width ?? -2));
  });

  test('the header offers the patient space to a visitor and the language switch', async ({ page }) => {
    await page.goto('/fr/medecins');
    await expect(page.locator('header').getByRole('link', { name: 'Espace patient' })).toHaveAttribute('href', /\/fr\/patient\/sign-in$/);
    await expect(page.locator('header').getByRole('button', { name: 'Langue' })).toBeVisible();
  });
});
