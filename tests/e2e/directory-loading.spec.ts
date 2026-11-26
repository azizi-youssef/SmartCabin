import { expect, test } from '@playwright/test';

/**
 * Coming back to the directory from a doctor's profile shows the page placeholder (`loading.tsx`) at once,
 * with the real page's geometry: the same container width, the same cards in the same columns, the search
 * panel where the real one is. The server answer is held back on purpose to give it time to be seen.
 *
 * (While a search runs on the directory itself, only the results area is replaced, by the placeholder of
 * `ResultsSkeleton`: that case needs a slow server to be seen and was checked by hand.)
 */
test('the page placeholder has the real page\'s width, columns and layout, then the page replaces it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/fr/medecins?tri=nom');
  await expect(page.locator('article').first()).toBeVisible();

  const real = await page.evaluate(() => ({
    content: Math.round(document.querySelector('main#main > div:last-child')?.getBoundingClientRect().width ?? -1),
    search: Math.round(document.querySelector('form[role="search"]')?.getBoundingClientRect().top ?? -1),
    card: Math.round(document.querySelector('article')?.getBoundingClientRect().width ?? -1),
    columns: getComputedStyle(document.querySelector('main#main ul.grid') as Element).gridTemplateColumns.split(' ').length,
  }));

  await page.locator('article').first().getByRole('link', { name: /Voir le profil/ }).click();
  await expect(page).toHaveURL(/\/fr\/medecins\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('link', { name: 'Tous les médecins' })).toBeVisible();

  // Hold the directory's data back (client navigations ask for it with the RSC header).
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/fr/medecins?**', async (route) => {
    if (route.request().headers()['rsc'] === '1') await held;
    await route.continue();
  });
  await page.route('**/fr/medecins', async (route) => {
    if (route.request().headers()['rsc'] === '1') await held;
    await route.continue();
  });

  await page.getByRole('link', { name: 'Tous les médecins' }).click();
  const placeholder = page.locator('div.min-h-dvh[aria-busy="true"]');
  await expect(placeholder).toBeVisible();

  const shown = await page.evaluate(() => {
    const root = document.querySelector('div.min-h-dvh[aria-busy="true"]');
    const content = root?.lastElementChild as HTMLElement | null;
    const grid = root?.querySelector('ul.grid');
    return {
      content: Math.round(content?.getBoundingClientRect().width ?? -1),
      search: Math.round(content?.firstElementChild?.getBoundingClientRect().top ?? -1),
      card: Math.round(grid?.firstElementChild?.getBoundingClientRect().width ?? -1),
      columns: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : -1,
      cards: grid?.children.length ?? 0,
    };
  });
  expect(shown.content, 'container width').toBe(real.content);
  expect(shown.card, 'card width').toBe(real.card);
  expect(shown.columns, 'columns').toBe(real.columns);
  expect(shown.cards, 'placeholder cards').toBeGreaterThanOrEqual(3);
  // The panel starts where the real one does, give or take the hero's text height.
  expect(Math.abs(shown.search - real.search), 'search panel offset in px').toBeLessThanOrEqual(24);

  release();
  await expect(placeholder).toHaveCount(0);
  await expect(page).toHaveURL(/\/fr\/medecins$/);
  await expect(page.locator('article').first()).toBeVisible();
});
