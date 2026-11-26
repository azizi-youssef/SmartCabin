import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/fr.json';

import { AppearanceSettings } from './appearance';

/* Theme and language are personal, immediate and remembered on the device (no save button). */
const replace = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ usePathname: () => '/w/demo/settings', useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }) }));

const view = () => render(<NextIntlClientProvider locale="fr" messages={messages}><AppearanceSettings /></NextIntlClientProvider>);

afterEach(() => {
  document.documentElement.removeAttribute('data-theme');
  document.cookie = 'sc-theme=;path=/;max-age=0';
  replace.mockClear();
});

describe('AppearanceSettings', () => {
  it('shows the current theme and language as selected', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    view();
    expect(screen.getByRole('radio', { name: 'Sombre' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Clair' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Français' })).toBeChecked();
  });

  it('applies a theme at once and remembers it in a cookie', async () => {
    view();
    await userEvent.click(screen.getByRole('radio', { name: 'Sombre' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.cookie).toContain('sc-theme=dark');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Sombre' })).toBeChecked());
    await userEvent.click(screen.getByRole('radio', { name: 'Clair' }));
    expect(document.cookie).toContain('sc-theme=light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('');
  });

  it('switches to the other language on the same page', async () => {
    view();
    await userEvent.click(screen.getByRole('radio', { name: 'العربية' }));
    expect(replace).toHaveBeenCalledWith('/w/demo/settings', { locale: 'ar' });
  });
});
