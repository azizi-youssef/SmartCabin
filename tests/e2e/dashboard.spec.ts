import { expect, test, type Page } from '@playwright/test';

import { ACCOUNTS, CLINICS, signIn } from './helpers/auth';
import { addFutureAppointment, cancelAppointments } from './helpers/db';

/**
 * The clinic dashboard as a doctor (Dr Karim, no MFA needed) and as a receptionist: what is shown once,
 * the role's main action, the five day figures, the week panel, the two columns, the rail and the top bar.
 * Numbers that depend on the date (the demo appointments slide out of the 7-day window) are checked by unit
 * tests (`wording.test.ts`, `dashboard.test.ts`), not here.
 */

const dashboard = `/fr/w/${CLINICS.amal}`;
const DATE = /(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) \d{1,2} \S+ \d{4}/;

async function openDashboard(page: Page, email: string, width = 1440, height = 900) {
  await page.setViewportSize({ width, height });
  await signIn(page, email);
  await expect(page).toHaveURL(new RegExp(`${dashboard}$`));
  await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
  // Every panel streams in behind a placeholder.
  await expect(page.locator('main#main [aria-busy="true"]')).toHaveCount(0);
}

// On screen: laid out, not hidden, and bigger than the 1 px box of a screen-reader-only text (the chart's sentences hold dates too).
const visibleCount = (page: Page, text: RegExp) =>
  page.getByText(text).evaluateAll((els) =>
    els.filter((e) => {
      const box = e.getBoundingClientRect();
      return e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && box.width > 2 && box.height > 2;
    }).length,
  );

test.describe('as a doctor', () => {
  test.beforeEach(async ({ page }) => {
    await openDashboard(page, ACCOUNTS.doctorKarim);
  });

  test('the main action is the doctor\'s day; booking and patients are secondary', async ({ page }) => {
    const main = page.locator('main#main');
    const header = main.locator('header').first();
    // Not started or paused: a button that opens (or resumes) the day and leads to the console. Running or finished: a link to it.
    const day = header.getByRole('button', { name: /^(Ouvrir ma journée|Reprendre ma journée)$/ }).or(header.getByRole('link', { name: 'Ma journée' }));
    await expect(day).toHaveCount(1);
    if ((await day.evaluate((el) => el.tagName)) === 'A') await expect(day).toHaveAttribute('href', new RegExp(`${dashboard}/doctor$`));
    await expect(main.getByRole('link', { name: 'Prendre un rendez-vous' })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Dossiers patients' })).toBeVisible();

    // The first (primary) action is navy, the others are outlined.
    const background = (el: ReturnType<Page['locator']>) => el.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(await background(day)).not.toBe(await background(main.getByRole('link', { name: 'Prendre un rendez-vous' })));
  });

  test('the day is opened from one place only: no second "open the day" control further down', async ({ page }) => {
    const main = page.locator('main#main');
    const queue = main.getByRole('region', { name: "Files d'attente" });
    await expect(queue.getByRole('button')).toHaveCount(0);
    await expect(queue.getByRole('link', { name: /Ouvrir (ma|la) journée/ })).toHaveCount(0);
    // And the queue card does not send a doctor to the front desk.
    await expect(queue.getByRole('link', { name: "Ouvrir l'accueil" })).toHaveCount(0);
  });

  test('nothing is said twice: the date, the clinic, the booking action, the scope', async ({ page }) => {
    const main = page.locator('main#main');
    expect(await visibleCount(page, DATE), 'the date, on screen').toBe(1);
    // The clinic is in the top bar only (not as a badge under the title).
    await expect(main.getByText('Cabinet Démo Al Amal')).toHaveCount(0);
    await expect(page.locator('header').getByText('Cabinet Démo Al Amal')).toBeVisible();
    // The scope is a discreet label beside the title, not a full-width banner.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tableau de bord');
    await expect(main.getByText('Périmètre : mes rendez-vous')).toBeVisible();
    await expect(main.locator('[role="status"]', { hasText: 'Vos rendez-vous uniquement' })).toHaveCount(0);
    // "Prendre un rendez-vous" is the header's action only, never repeated in the empty list.
    await expect(main.getByRole('link', { name: 'Prendre un rendez-vous' })).toHaveCount(1);
  });

  test('on a phone the date is shown by the page, since the top bar hides it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    expect(await visibleCount(page, DATE), 'the date, on screen').toBe(1);
  });

  test('the scope label explains itself on hover and on keyboard focus', async ({ page }) => {
    const badge = page.locator('main#main').getByText('Périmètre : mes rendez-vous');
    await badge.focus();
    await expect(page.getByRole('tooltip')).toContainText('Vos rendez-vous uniquement (rôle médecin).');
    // Without the tooltip the same sentence is still there for a screen reader.
    await expect(badge.locator('.sr-only')).toContainText('Vos rendez-vous uniquement');
  });

  test('five day figures, the no-show rate only in the week panel', async ({ page }) => {
    const row = page.getByLabel('Activité du jour');
    const labels = await row.locator('dt').allTextContents();
    expect(labels).toEqual(['Rendez-vous du jour', 'À venir', 'En clinique', 'Terminés', 'Annulés']);
    await expect(row.getByText("Taux d'absence")).toHaveCount(0);
    await expect(page.getByRole('region', { name: '7 derniers jours' }).getByText("Taux d'absence")).toBeVisible();

    // A figure is 28 px and bold (a zero is medium: it recedes); every card has the same height and the line under the figure.
    const figures = await row.locator('dd.text-metric').evaluateAll((els) => els.map((el) => ({ text: (el.textContent ?? '').trim(), size: getComputedStyle(el).fontSize, weight: Number(getComputedStyle(el).fontWeight) })));
    expect(figures).toHaveLength(5);
    for (const f of figures) {
      expect(f.size).toBe('28px');
      expect(f.weight, `weight of ${f.text}`).toBeGreaterThanOrEqual(f.text === '0' ? 500 : 600);
    }
    const heights = await row.locator('> div, > a').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size, `card heights ${heights.join(', ')}`).toBe(1);
  });

  test('a zero recedes: it is lighter than a figure that says something', async ({ page }) => {
    const row = page.getByLabel('Activité du jour');
    const figures = await row.locator('dd.text-metric').evaluateAll((els) => els.map((e) => ({ text: (e.textContent ?? '').trim(), color: getComputedStyle(e).color })));
    const zeros = figures.filter((f) => f.text === '0');
    const others = figures.filter((f) => f.text !== '0' && f.text !== '—');
    expect(zeros.length + others.length).toBe(5);
    // Every zero shares one colour; none of the other figures has it.
    expect(new Set(zeros.map((z) => z.color)).size).toBeLessThanOrEqual(1);
    for (const z of zeros) for (const o of others) expect(z.color, `zero ${z.color} against ${o.text} ${o.color}`).not.toBe(o.color);
  });

  test('the day strip and the panels share one surface language: 8 px corners, no shadow', async ({ page }) => {
    const surfaces = await page.evaluate(() => {
      const radius = (el: Element | null) => (el ? getComputedStyle(el).borderTopLeftRadius : null);
      const shadow = (el: Element | null) => (el ? getComputedStyle(el).boxShadow : null);
      const strip = document.querySelector('dl[aria-label="Activité du jour"]');
      const week = document.querySelector('#week-title')?.closest('section')?.querySelector('dl') ?? null;
      const queue = document.querySelector('#queue-title')?.closest('section')?.querySelector('div.rounded-lg') ?? null;
      return { strip: [radius(strip), shadow(strip)], week: [radius(week), shadow(week)], queue: [radius(queue), shadow(queue)] };
    });
    for (const [name, [corner, shadow]] of Object.entries(surfaces)) {
      if (corner === null) continue;
      expect(corner, `${name} corner`).toBe('8px');
      expect(shadow, `${name} shadow`).toBe('none');
    }
  });

  test('"À traiter" with nothing to do is one quiet line, not a bordered box', async ({ page }) => {
    const none = page.locator('section[aria-labelledby="attention-title"]').getByText(/Rien à traiter|Rien à signaler/);
    test.skip((await none.count()) === 0, 'something to handle in the demo data');
    const box = await none.first().evaluate((el) => ({ border: getComputedStyle(el).borderTopWidth, background: getComputedStyle(el).backgroundColor, height: Math.round(el.getBoundingClientRect().height) }));
    expect(box.border).toBe('0px');
    expect(box.background).toBe('rgba(0, 0, 0, 0)');
    expect(box.height).toBeLessThanOrEqual(24);
  });

  test('"7 derniers jours": a chart of the seven days first, then the figures, rows of the same height', async ({ page }) => {
    const week = page.getByRole('region', { name: '7 derniers jours' });
    const days = week.getByRole('figure').getByRole('listitem');
    await expect(days).toHaveCount(7);
    // Each day says its date and its count to a screen reader; the bars themselves are decorative.
    for (let i = 0; i < 7; i += 1) await expect(days.nth(i)).toContainText(/\d{4}\s?: (aucun rendez-vous|\d+ rendez-vous)/);
    // Today is the last bar, and the only one in the accent colour.
    const accent = await week.getByRole('figure').locator('span.bg-accent').count();
    expect(accent).toBeLessThanOrEqual(1);
    if (accent === 1) await expect(days.nth(6).locator('span.bg-accent')).toHaveCount(1);
    // The rows under it keep about one height whether or not they have a change to say.
    const heights = await week.locator('dl > div').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    // The week's appointments are the chart's own header, not a fifth row.
    await expect(week.getByRole('figure').getByText('Rendez-vous', { exact: true })).toBeVisible();
    expect(heights.length).toBe(4);
    expect(Math.max(...heights) - Math.min(...heights), `row heights ${heights.join(', ')}`).toBeLessThanOrEqual(12);
  });

  test('when nothing is left today, the list shows the days that follow, each with its date', async ({ page }) => {
    // Dr Karim has nothing today in the seed: two appointments far ahead (cancelled again afterwards) are what comes next.
    const ids = [await addFutureAppointment(ACCOUNTS.doctorKarim, 40, '10:00'), await addFutureAppointment(ACCOUNTS.doctorKarim, 41, '09:30')];
    try {
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
      await expect(page.locator('main#main [aria-busy="true"]')).toHaveCount(0);
      const next = page.getByRole('region', { name: 'Prochains rendez-vous' });
      await expect(next.getByText("Plus rien aujourd'hui : voici la suite de l'agenda.")).toBeVisible();
      await expect(next.getByRole('row')).toHaveCount(3); // the header and the two appointments
      // Each row names its day, the first is not marked "Suivant" (that mark is for today's next patient), and the
      // doctor's own name is not repeated on every row.
      const days = await next.locator('tbody tr td:first-child > span > span:first-child').allTextContents();
      expect(days).toHaveLength(2);
      for (const d of days) expect(d).toMatch(/^(lun|mar|mer|jeu|ven|sam|dim)\.? \d{1,2} \S+/);
      await expect(next.getByText('Suivant')).toHaveCount(0);
      await expect(next.getByRole('columnheader', { name: 'Médecin' })).toHaveCount(0);
      await expect(next.getByRole('link', { name: /^\d{2}:\d{2}/ })).toHaveCount(2);
    } finally {
      await cancelAppointments(ids);
    }
  });

  test('"7 derniers jours": the comparison is worded per row, never repeated as "pas de période"', async ({ page }) => {
    const week = page.getByRole('region', { name: '7 derniers jours' });
    await expect(week.getByText(/Pas de période précédente comparable/i)).toHaveCount(0);
    // A percentage appears only against a previous value of 10 or more: never "+100 %" for 1 → 2.
    const text = await week.innerText();
    expect(text).not.toMatch(/\+100\s?%/);
    await expect(week.getByText('Attente moyenne')).toBeVisible();
    await expect(week.getByText('Occupation')).toBeVisible();
  });

  test('the queue card says so when no day is open, and leaves the button to the header', async ({ page }) => {
    const queue = page.getByRole('region', { name: "Files d'attente" });
    const empty = queue.getByText("Aucune journée de consultation n'est encore ouverte aujourd'hui.");
    if (await empty.isVisible()) {
      await expect(queue.getByRole('button')).toHaveCount(0);
      await expect(queue.getByRole('link')).toHaveCount(0);
    } else {
      await expect(queue.getByRole('table')).toBeVisible();
    }
    // A doctor's day is opened from the header: the card says so in words, with no button of its own.
    const next = page.getByRole('region', { name: 'Prochains rendez-vous' });
    await expect(next.getByRole('link', { name: 'Prendre un rendez-vous' })).toHaveCount(0);
    await expect(next.getByRole('button')).toHaveCount(0);
  });
});

test.describe('layout', () => {
  async function geometry(page: Page) {
    return page.evaluate(() => {
      const strip = document.querySelector('dl[aria-label="Activité du jour"]') as HTMLElement;
      const cells = [...strip.children].map((c) => c.getBoundingClientRect());
      const left = document.querySelector('#attention-title')?.closest('div.grid') as HTMLElement | null;
      const week = document.querySelector('#week-title')?.closest('section') as HTMLElement | null;
      const l = left?.getBoundingClientRect();
      const w = week?.getBoundingClientRect();
      return {
        rows: new Set(cells.map((c) => Math.round(c.top))).size,
        // Cards in the first row (a strip may share its last row out, so the columns are counted on the first one).
        columns: cells.filter((c) => Math.round(c.top) === Math.round(cells[0]!.top)).length,
        lastRowFull: (() => {
          const frame = strip.getBoundingClientRect();
          const last = cells[cells.length - 1]!;
          const sameRow = cells.filter((c) => Math.round(c.top) === Math.round(last.top));
          // The last row reaches both edges of the strip: no cell sits next to an empty one.
          return Math.round(Math.min(...sameRow.map((c) => c.left))) <= Math.round(frame.left) + 1 && Math.round(Math.max(...sameRow.map((c) => c.right))) >= Math.round(frame.right) - 1;
        })(),
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        side: l && w ? Math.abs(Math.round(w.top) - Math.round(l.top)) < 8 && w.left > l.right - 1 : null,
        leftBottom: l ? Math.round(l.bottom + window.scrollY) : null,
        weekBottom: w ? Math.round(w.bottom + window.scrollY) : null,
      };
    });
  }

  for (const size of [
    { width: 1920, height: 1080, cardsPerRow: 5, sideBySide: true },
    { width: 1440, height: 900, cardsPerRow: 5, sideBySide: true },
    { width: 1280, height: 800, cardsPerRow: 5, sideBySide: true },
    { width: 1024, height: 768, cardsPerRow: 3, sideBySide: false },
    { width: 768, height: 1024, cardsPerRow: 3, sideBySide: false },
    { width: 390, height: 844, cardsPerRow: 2, sideBySide: false },
  ] as const) {
    test(`${size.width}px: ${size.cardsPerRow} cards per row, ${size.sideBySide ? 'two columns' : 'one column'}, no horizontal scroll`, async ({ page }) => {
      await openDashboard(page, ACCOUNTS.doctorKarim, size.width, size.height);
      const g = await geometry(page);
      expect(g.columns, 'cards per row').toBe(size.cardsPerRow);
      expect(g.lastRowFull, 'the last row of cards fills the strip').toBe(true);
      expect(g.side, 'start and end columns side by side').toBe(size.sideBySide);
      expect(g.overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
      if (size.sideBySide && g.leftBottom !== null && g.weekBottom !== null) {
        // The start column does not stop far above the end column (no large empty area under it). The demo day is
        // empty, the shortest the start column gets (a quiet "À traiter", an empty list, an empty queue): with
        // appointments it only grows. The bound is about one panel, not a few pixels.
        expect(g.leftBottom, `columns end at ${g.leftBottom} and ${g.weekBottom}`).toBeGreaterThanOrEqual(g.weekBottom - 200);
      }
    });
  }
});

test.describe('rail and top bar', () => {
  test.beforeEach(async ({ page }) => {
    await openDashboard(page, ACCOUNTS.doctorKarim, 1280, 800);
  });

  test('the active page and a hovered page look different, and the active one is announced', async ({ page }) => {
    const rail = page.getByRole('navigation', { name: 'Navigation principale' });
    const active = rail.getByRole('link', { name: 'Tableau de bord' });
    await expect(active).toHaveAttribute('aria-current', 'page');
    const other = rail.getByRole('link', { name: 'Statistiques' });
    await expect(other).not.toHaveAttribute('aria-current', 'page');

    const fill = (link: typeof active) => link.evaluate((el) => getComputedStyle(el).backgroundColor);
    const resting = await fill(other);
    await other.hover();
    const hovered = await fill(other);
    const current = await fill(active);
    expect(hovered, 'hover changes the fill').not.toBe(resting);
    expect(current, 'active is not the hover fill').not.toBe(hovered);
    // The active item also carries the accent bar and a bolder label.
    expect(await active.locator('span[aria-hidden]').first().evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBeGreaterThanOrEqual(4);
    expect(Number(await active.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThan(Number(await other.evaluate((el) => getComputedStyle(el).fontWeight)));
  });

  test('the user block shows name and role, truncates the e-mail and keeps clear of the bottom edge', async ({ page }) => {
    const rail = page.locator('aside');
    await expect(rail.getByText('Dr Karim Démo')).toBeVisible();
    await expect(rail.getByText('Médecin')).toBeVisible();
    const email = rail.getByText('dr.karim@example.test');
    await expect(email).toHaveCSS('text-overflow', 'ellipsis');
    // Room under the block for the development indicator (24 px at least in development, 16 px in production).
    const room = await rail.evaluate((el) => {
      const block = el.querySelector('div.border-t') as HTMLElement;
      return Math.round(el.getBoundingClientRect().bottom - block.lastElementChild!.getBoundingClientRect().bottom);
    });
    expect(room).toBeGreaterThanOrEqual(16);
  });

  test('the top bar names the person and has a labelled account menu', async ({ page }) => {
    // The name is made of text (no aria-label that could differ from what is on screen): the words of the
    // menu, then the visible name and role.
    const menu = page.getByRole('button', { name: 'Menu du compte Dr Karim Démo Médecin' });
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Dr Karim Démo');
    await expect(menu).toContainText('Médecin');
    // Below md only the icon is shown: the name still says who and what.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('button', { name: 'Menu du compte Dr Karim Démo, Médecin' })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await menu.click();
    await expect(page.getByRole('menuitem', { name: /Se déconnecter/ })).toBeVisible();
  });
});

test.describe('accessibility', () => {
  test('every icon-only button or link has an accessible name', async ({ page }) => {
    await openDashboard(page, ACCOUNTS.doctorKarim);
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll('button, a[href], [role="button"]')]
        .filter((el) => el.getClientRects().length > 0)
        .filter((el) => !(el.textContent ?? '').trim() && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.getAttribute('title'))
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    expect(unnamed).toEqual([]);
  });

  test('the keyboard reaches every control and each one shows a focus indicator', async ({ page }) => {
    await openDashboard(page, ACCOUNTS.doctorKarim);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    const lacking: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 60; i += 1) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(async () => {
        // The focus ring fades in over 150 ms (--sc-duration-fast): read the style once it has settled.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0 && style.outlineColor !== 'rgba(0, 0, 0, 0)';
        // A stretched link draws its ring on its ::after (the dashboard's linked cards).
        const shadow = style.boxShadow !== 'none' || getComputedStyle(el, '::after').boxShadow !== 'none';
        return { id: `${el.tagName}:${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}`, visible: outline || shadow };
      });
      if (!info) break;
      if (seen.has(info.id)) continue;
      seen.add(info.id);
      if (!info.visible) lacking.push(info.id);
    }
    expect(seen.size, 'controls reached').toBeGreaterThan(10);
    expect(lacking, 'controls without a focus indicator').toEqual([]);
  });
});

test.describe('as a receptionist', () => {
  test('keeps its main action, and the page shows no doctor-only element', async ({ page }) => {
    await openDashboard(page, ACCOUNTS.receptionAmal);
    const main = page.locator('main#main');
    await expect(main.getByRole('link', { name: 'Prendre un rendez-vous' })).toBeVisible();
    await expect(main.getByText(/Ouvrir ma journée|Reprendre ma journée/)).toHaveCount(0);
    await expect(main.getByText('Périmètre : mes rendez-vous')).toHaveCount(0);
    expect(await visibleCount(page, DATE), 'the date, on screen').toBe(1);
    const queue = page.getByRole('region', { name: "Files d'attente" });
    // No doctor record here: the button leads to reception, where the day's controls are.
    const open = queue.getByRole('link', { name: 'Ouvrir la journée de consultation' });
    if (await open.count()) await expect(open).toHaveAttribute('href', new RegExp(`${dashboard}/reception$`));
  });
});
