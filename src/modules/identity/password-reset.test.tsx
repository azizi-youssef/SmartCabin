import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../messages/fr.json';
import { ForgotPasswordForm, NewPasswordForm } from './ui/account-forms';

/*
 * Password reset: the "forgot password" request and the new-password form. The server actions
 * are replaced as a whole (the real module is server-only).
 */
const actions = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(),
  updatePassword: vi.fn(),
  signUp: vi.fn(),
}));
vi.mock('./actions', () => actions);

function renderWithIntl(node: ReactNode) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages} timeZone="Africa/Casablanca">
      {node}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', ''); // no CAPTCHA widget in these tests
  actions.requestPasswordReset.mockResolvedValue({ ok: true, data: undefined });
  actions.updatePassword.mockResolvedValue({ ok: true, data: undefined });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('ForgotPasswordForm', () => {
  it('refuses an invalid e-mail address without calling the server', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText(/Adresse e-mail/), 'pas-une-adresse');
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByText(messages.forms.errors.invalidEmail)).toBeInTheDocument();
    expect(actions.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('asks for a link and shows the same confirmation whether or not the account exists', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText(/Adresse e-mail/), 'gerant@example.test');
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByText(messages.password.sentTitle)).toBeInTheDocument();
    expect(actions.requestPasswordReset).toHaveBeenCalledWith('fr', { email: 'gerant@example.test' }, undefined);
  });

  it('reports a refusal such as too many attempts, and lets the person try again', async () => {
    const user = userEvent.setup();
    actions.requestPasswordReset.mockResolvedValue({ ok: false, code: 'RATE_LIMITED' });
    renderWithIntl(<ForgotPasswordForm />);
    await user.type(screen.getByLabelText(/Adresse e-mail/), 'gerant@example.test');
    await user.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.RATE_LIMITED);
    expect(screen.getByRole('button', { name: 'Envoyer le lien' })).toBeEnabled();
  });
});

describe('NewPasswordForm', () => {
  it('checks the rules and the confirmation before calling the server', async () => {
    const user = userEvent.setup();
    renderWithIntl(<NewPasswordForm />);
    await user.type(screen.getByLabelText(/^Nouveau mot de passe/), 'court1');
    await user.type(screen.getByLabelText(/Confirmer le mot de passe/), 'autre');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }));
    expect(await screen.findByText(messages.forms.errors.passwordTooShort)).toBeInTheDocument();
    expect(screen.getByText(messages.forms.errors.passwordMismatch)).toBeInTheDocument();
    expect(actions.updatePassword).not.toHaveBeenCalled();
  });

  it('saves a valid new password', async () => {
    const user = userEvent.setup();
    renderWithIntl(<NewPasswordForm />);
    await user.type(screen.getByLabelText(/^Nouveau mot de passe/), 'Cabinet2026x');
    await user.type(screen.getByLabelText(/Confirmer le mot de passe/), 'Cabinet2026x');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }));
    await waitFor(() => expect(actions.updatePassword).toHaveBeenCalledWith('fr', { password: 'Cabinet2026x', confirm: 'Cabinet2026x' }));
  });

  it('reports a password the server finds too weak', async () => {
    const user = userEvent.setup();
    actions.updatePassword.mockResolvedValue({ ok: false, code: 'WEAK_PASSWORD' });
    renderWithIntl(<NewPasswordForm />);
    await user.type(screen.getByLabelText(/^Nouveau mot de passe/), 'Cabinet2026x');
    await user.type(screen.getByLabelText(/Confirmer le mot de passe/), 'Cabinet2026x');
    await user.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.WEAK_PASSWORD);
  });
});
