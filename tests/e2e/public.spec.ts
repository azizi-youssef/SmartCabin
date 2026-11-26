import { expect, test } from '@playwright/test';

import { CLINICS, signIn } from './helpers/auth';

/** What anyone can reach without signing in: the public pages, the guards in front of the workspace, the headers. */

test.describe('public pages', () => {
  test('the doctor directory answers in French and in Arabic (RTL)', async ({ page }) => {
    await page.goto('/fr/medecins');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.getByRole('search')).toBeVisible();

    await page.goto('/ar/medecins');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('search')).toBeVisible();
  });

  test('a clinic booking page fits a 375 px screen without horizontal scroll', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    for (const locale of ['fr', 'ar'] as const) {
      await page.goto(`/${locale}/c/${CLINICS.amal}`);
      await expect(page.locator('main#main')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${locale}: horizontal overflow in px`).toBeLessThanOrEqual(0);
    }
    await context.close();
  });

  test('an unknown page is a localized 404', async ({ page }) => {
    const response = await page.goto('/fr/cette-page-n-existe-pas');
    expect(response?.status()).toBe(404);
    await expect(page.getByText(/Page introuvable/)).toBeVisible();
  });
});

test.describe('guards and headers', () => {
  test('the workspace sends an anonymous visitor to the sign-in page', async ({ page }) => {
    await page.goto(`/fr/w/${CLINICS.amal}/patients`);
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  });

  test('every page carries the security headers (SC-AUD-05) and a request id (SC-AUD-04)', async ({ page }) => {
    const response = await page.goto('/fr/sign-in');
    const headers = response?.headers() ?? {};
    expect(headers['content-security-policy']).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=_-]+'/);
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['strict-transport-security']).toContain('max-age=31536000');
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-request-id']).toBeTruthy();
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('the sign-in fields have an accessible name (label wired to the input)', async ({ page }) => {
    await page.goto('/fr/sign-in');
    await expect(page.getByLabel(/^Adresse e-mail/)).toHaveAttribute('type', 'email');
    await expect(page.getByLabel(/^Mot de passe/)).toHaveAttribute('type', 'password');
  });

  test('a wrong password gets one generic answer and no session', async ({ page }) => {
    await signIn(page, 'reception.riad@example.test', 'pas-le-bon-mot-de-passe-1');
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/fr\/sign-in/);
  });

  test('the HttpOnly session cookie is not readable by page scripts (SC-AUD-06)', async ({ page }) => {
    await signIn(page, 'reception.riad@example.test');
    await expect(page).toHaveURL(/\/fr\/w\//);
    const visibleToScripts = await page.evaluate(() => document.cookie);
    expect(visibleToScripts).not.toMatch(/sb-.*-auth-token/);
    const cookies = await page.context().cookies();
    const session = cookies.filter((c) => /^sb-.*-auth-token/.test(c.name));
    expect(session.length).toBeGreaterThan(0);
    for (const cookie of session) {
      expect(cookie.httpOnly, cookie.name).toBe(true);
      expect(cookie.sameSite, cookie.name).toBe('Lax');
    }
  });
});
