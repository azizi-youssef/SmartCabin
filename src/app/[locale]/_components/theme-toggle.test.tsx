import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/fr.json';

import { ThemeToggle } from './topbar';

/*
 * The theme toggle reads <html data-theme> as an external store and writes it back with a cookie
 * (no copy of the theme in component state). The rest of topbar.tsx is mocked away.
 */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
  usePathname: () => '/',
}));
vi.mock('@/modules/identity/actions', () => ({ signOut: vi.fn() }));

const wrap = (node: ReactNode) => <NextIntlClientProvider locale="fr" messages={messages}>{node}</NextIntlClientProvider>;

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.cookie = 'sc-theme=;path=/;max-age=0';
});

describe('ThemeToggle', () => {
  it('starts from the theme the server put on <html> and offers the other one', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    render(wrap(<ThemeToggle />));
    expect(screen.getByRole('button', { name: 'Passer en mode clair' })).toBeInTheDocument();
  });

  it('switches the theme, remembers it in a cookie and follows a change made elsewhere', async () => {
    render(wrap(<ThemeToggle />));
    await userEvent.click(screen.getByRole('button', { name: 'Passer en mode sombre' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.cookie).toContain('sc-theme=dark');
    expect(await screen.findByRole('button', { name: 'Passer en mode clair' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Passer en mode clair' }));
    expect(document.cookie).toContain('sc-theme=light');
    expect(await screen.findByRole('button', { name: 'Passer en mode sombre' })).toBeInTheDocument();

    document.documentElement.setAttribute('data-theme', 'dark');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Passer en mode clair' })).toBeInTheDocument());
  });
});
