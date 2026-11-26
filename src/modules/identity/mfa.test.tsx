import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../messages/fr.json';
import { MfaForm } from './ui/auth-forms';

/*
 * TOTP enrollment and verification form (MD-23). The server actions are replaced as a whole:
 * the real module is server-only (Supabase server client), so it is never loaded here.
 */
const actions = vi.hoisted(() => ({
  startTotpEnrollment: vi.fn(),
  verifyTotp: vi.fn(),
  signInWithPassword: vi.fn(),
  sendPhoneCode: vi.fn(),
  verifyPhoneCode: vi.fn(),
}));
vi.mock('./actions', () => actions);

const ENROLLMENT = { factorId: 'factor-123', qrCode: 'data:image/svg+xml;base64,PHN2Zy8+', secret: 'ABCDEF' };

function renderForm(verifiedFactorId: string | null = null) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages} timeZone="Africa/Casablanca">
      <MfaForm verifiedFactorId={verifiedFactorId} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '');
  actions.startTotpEnrollment.mockResolvedValue({ ok: true, data: ENROLLMENT });
  actions.verifyTotp.mockResolvedValue({ ok: true, data: undefined });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('MfaForm', () => {
  it('enrolls an authenticator app, shows the QR code and the secret, then verifies the code', async () => {
    const user = userEvent.setup();
    const { container } = renderForm();
    await user.click(screen.getByRole('button', { name: "Configurer l'application" }));
    expect(actions.startTotpEnrollment).toHaveBeenCalledTimes(1);

    await screen.findByText(messages.auth.mfaScan);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(ENROLLMENT.qrCode);
    expect(screen.getByText(ENROLLMENT.secret)).toBeInTheDocument();

    const verify = screen.getByRole('button', { name: 'Vérifier' });
    expect(verify).toBeDisabled(); // 6 digits needed
    await user.type(screen.getByLabelText(/Code à 6 chiffres/), '12a34 56');
    expect(screen.getByLabelText(/Code à 6 chiffres/)).toHaveValue('123456'); // digits only
    expect(verify).toBeEnabled();
    await user.click(verify);
    await waitFor(() => expect(actions.verifyTotp).toHaveBeenCalledWith('fr', { factorId: 'factor-123', code: '123456' }));
  });

  it('asks for the code of an already enrolled factor without enrolling again', async () => {
    const user = userEvent.setup();
    renderForm('factor-existing');
    expect(screen.getByText(messages.auth.mfaChallengeIntro)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Configurer l'application" })).toBeNull();
    await user.type(screen.getByLabelText(/Code à 6 chiffres/), '654321');
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    await waitFor(() => expect(actions.verifyTotp).toHaveBeenCalledWith('fr', { factorId: 'factor-existing', code: '654321' }));
    expect(actions.startTotpEnrollment).not.toHaveBeenCalled();
  });

  it('says so when the code is wrong, and when enrollment cannot start', async () => {
    const user = userEvent.setup();
    actions.verifyTotp.mockResolvedValue({ ok: false, code: 'INVALID_CODE' });
    const { unmount } = renderForm('factor-existing');
    await user.type(screen.getByLabelText(/Code à 6 chiffres/), '000000');
    await user.click(screen.getByRole('button', { name: 'Vérifier' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.INVALID_CODE);
    unmount();

    actions.startTotpEnrollment.mockResolvedValue({ ok: false, code: 'UNAVAILABLE' });
    renderForm();
    await user.click(screen.getByRole('button', { name: "Configurer l'application" }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.UNAVAILABLE);
  });
});
