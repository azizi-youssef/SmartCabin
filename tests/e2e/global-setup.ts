import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';

import { withDb } from './helpers/db';

/**
 * Fails fast, with the command to run, when the suite cannot mean anything: no browser for this
 * Playwright version, no local Supabase, a database behind the code, or a production build older
 * than the sources it should contain.
 */
export default async function globalSetup(): Promise<void> {
  const problems: string[] = [];

  // Browsers live in the user profile (%LOCALAPPDATA%\ms-playwright), one folder per Playwright build.
  // With E2E_BROWSER_CHANNEL (chrome, msedge) the browser already on the machine is used instead.
  if (!process.env['E2E_BROWSER_CHANNEL'] && !existsSync(chromium.executablePath())) {
    problems.push(
      'Chromium is not installed for this Playwright version: pnpm exec playwright install chromium' +
        " (or use the Chrome already installed: $env:E2E_BROWSER_CHANNEL = 'chrome')",
    );
  }

  if (process.env['E2E_BASE_URL']) {
    if (problems.length > 0) throw new Error(`The end-to-end suite cannot start:\n- ${problems.join('\n- ')}`);
    return;
  }

  try {
    await withDb(async (db) => {
      const { rows } = await db.query<{ n: string }>(
        `select count(*) as n from information_schema.columns
         where table_schema = 'public' and table_name = 'permissions' and column_name = 'requires_mfa'`,
      );
      if (rows[0]?.n !== '1') problems.push('The local database is behind the code (migration 0039): pnpm exec supabase migration up --local');
      const seeded = await db.query('select 1 from auth.users where email = $1', ['reception.riad@example.test']);
      if (seeded.rowCount === 0) problems.push('The development seed is missing (accounts @example.test): pnpm db:reset');
    });
  } catch {
    problems.push('The local database does not answer on TEST_DATABASE_URL (default 127.0.0.1:54322): pnpm stack:start');
  }

  if (!process.env['E2E_SKIP_BUILD_CHECK']) {
    const built = mtime(join('.next', 'BUILD_ID'));
    if (built === null) {
      problems.push('There is no production build: pnpm build');
    } else {
      const newest = newestSource(['src', 'messages']);
      if (newest !== null && newest > built) problems.push('The production build is older than the sources: pnpm build (or E2E_SKIP_BUILD_CHECK=1)');
    }
  }

  if (problems.length > 0) {
    throw new Error(`The end-to-end suite cannot start:\n- ${problems.join('\n- ')}`);
  }
}

function mtime(path: string): number | null {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

function newestSource(roots: string[]): number | null {
  let newest: number | null = null;
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) visit(path);
      else {
        const m = mtime(path);
        if (m !== null && (newest === null || m > newest)) newest = m;
      }
    }
  };
  for (const root of roots) visit(root);
  return newest;
}
