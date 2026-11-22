// Tests for MFA enrollment and verification flow
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { MfaForm } from './ui/auth-forms';
import * as actions from './actions';

vi.mock('./actions', async () => {
  const actual = await vi.importActual('./actions');
  return {
    ...actual,
    startTotpEnrollment: vi.fn().mockResolvedValue({ ok: true, data: { qrCode: 'data:image/svg+xml;base64,PHN2Zy8+', factorId: 'factor-123', secret: 'ABCDEF' } }),
    verifyTotp: vi.fn().mockResolvedValue({ ok: true }),
  };
});

describe('MfaForm', () => {
  test('enrolls and verifies TOTP successfully', async () => {
    render(<MfaForm verifiedFactorId={null} />);
    // Start enrollment
    fireEvent.click(screen.getByRole('button', { name: /mfaStart/i }));
    await waitFor(() => expect(actions.startTotpEnrollment).toHaveBeenCalled());
    // Verify UI shows QR code and secret
    expect(screen.getByAltText('')).toBeInTheDocument();
    // Enter code and submit
    const codeInput = screen.getByLabelText(/mfaCode/i);
    fireEvent.change(codeInput, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /mfaVerify/i }));
    await waitFor(() => expect(actions.verifyTotp).toHaveBeenCalledWith(expect.any(String), { factorId: 'factor-123', code: '123456' }));
  });
});
