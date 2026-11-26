import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/fr.json';
import { ToastProvider } from '@/shared/ui/toast';

import { ClinicActionsMenu, ClinicStatusActions } from './clinic-status-actions';
import { PlanActionsMenu } from './plan-actions-menu';

/*
 * Platform console menus: every status change is confirmed, destructive ones need a reason
 * before they can be confirmed, and retiring a plan says what happens to its subscriptions.
 * The server actions are replaced as a whole (the real module is server-only).
 */
const actions = vi.hoisted(() => ({
  setClinicStatus: vi.fn(),
  setPlanActive: vi.fn(),
  savePlan: vi.fn(),
  setSubscription: vi.fn(),
  markSubscriptionPaid: vi.fn(),
  updateClinicDetails: vi.fn(),
}));
vi.mock('../actions', () => actions);
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn() }),
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

function renderWithIntl(node: ReactNode) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages} timeZone="Africa/Casablanca">
      <ToastProvider closeLabel="Fermer">{node}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

const CLINIC = { id: '11111111-1111-4111-8111-111111111111', name: 'Cabinet Al Amal' };

beforeEach(() => {
  actions.setClinicStatus.mockResolvedValue({ ok: true, data: undefined });
  actions.setPlanActive.mockResolvedValue({ ok: true, data: undefined });
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('clinic status changes', () => {
  it('asks for a reason before suspending, from the row menu', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ClinicActionsMenu clinic={{ ...CLINIC, status: 'active' }} />);
    await user.click(screen.getByRole('button', { name: 'Actions pour Cabinet Al Amal' }));
    expect(screen.getByRole('menuitem', { name: /Voir la fiche/ })).toHaveAttribute('href', `/platform/clinics/${CLINIC.id}`);
    expect(screen.getByRole('menuitem', { name: /Modifier les informations/ })).toHaveAttribute('href', `/platform/clinics/${CLINIC.id}?modifier=1`);
    expect(screen.queryByRole('menuitem', { name: 'Valider' })).toBeNull();
    await user.click(screen.getByRole('menuitem', { name: 'Suspendre' }));

    const dialog = await screen.findByRole('alertdialog');
    const confirm = screen.getByRole('button', { name: 'Suspendre' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/Motif de la suspension/), 'ok');
    expect(confirm).toBeDisabled(); // 3 characters at least
    await user.type(screen.getByLabelText(/Motif de la suspension/), ' : impayé');
    await user.click(confirm);
    await waitFor(() => expect(actions.setClinicStatus).toHaveBeenCalledWith({ clinicId: CLINIC.id, status: 'suspended', reason: 'ok : impayé' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(refresh).toHaveBeenCalled();
  });

  it('keeps the dialog open with the error when the database refuses', async () => {
    const user = userEvent.setup();
    actions.setClinicStatus.mockResolvedValue({ ok: false, code: 'CLINIC_INVALID_TRANSITION' });
    renderWithIntl(<ClinicStatusActions clinic={{ ...CLINIC, status: 'pending_approval' }} />);
    await user.click(screen.getByRole('button', { name: 'Valider' }));
    await user.click(await screen.findByRole('button', { name: 'Valider', hidden: false }));
    expect(await screen.findByRole('alert')).toHaveTextContent(messages.errors.CLINIC_INVALID_TRANSITION);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(actions.setClinicStatus).toHaveBeenCalledWith({ clinicId: CLINIC.id, status: 'active' });
  });

  it('offers nothing to change for a closed clinic', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ClinicActionsMenu clinic={{ ...CLINIC, status: 'closed' }} />);
    await user.click(screen.getByRole('button', { name: 'Actions pour Cabinet Al Amal' }));
    expect(screen.queryByRole('menuitem', { name: /Modifier les informations/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Fermer|Suspendre|Réactiver/ })).toBeNull();
  });
});

describe('plan menu', () => {
  const PLAN = {
    id: '22222222-2222-4222-8222-222222222222', code: 'pro', nameFr: 'Pro', nameAr: 'برو', monthlyPriceMad: '400.00', graceDays: 7,
    isPublic: true, isActive: true, limits: { max_doctors: 3, max_staff: 10, monthly_sms_quota: 500 },
  };
  const USAGE = {
    clinics: 2, byStatus: { trialing: 0, active: 1, past_due: 1, cancelled: 0, expired: 0 }, paying: 1, mrrMad: '400.00',
    atDoctorLimit: 1, atStaffLimit: 0, atSmsQuota: 0,
  };

  it('retires a plan after saying that its subscriptions are kept', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PlanActionsMenu plan={PLAN} name="Pro" usage={USAGE} isTrialPlan={false} />);
    await user.click(screen.getByRole('button', { name: 'Actions pour la formule Pro' }));
    expect(screen.getByRole('menuitem', { name: /Voir les abonnements/ })).toHaveAttribute('href', '/platform?formule=pro');
    await user.click(screen.getByRole('menuitem', { name: /Retirer la formule/ }));
    expect(await screen.findByText(/Les 2 cabinets abonnés la gardent/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer la formule' }));
    await waitFor(() => expect(actions.setPlanActive).toHaveBeenCalledWith(PLAN.id, false));
  });

  it('keeps the trial plan of new clinics active, and shows a plan usage', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PlanActionsMenu plan={{ ...PLAN, code: 'pilot' }} name="Pilote" usage={USAGE} isTrialPlan />);
    await user.click(screen.getByRole('button', { name: 'Actions pour la formule Pilote' }));
    expect(screen.getByRole('menuitem', { name: /Retirer la formule/ })).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('menuitem', { name: /Voir l'utilisation/ }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Utilisation de Pilote');
    expect(dialog).toHaveTextContent('1 cabinet payant');
    expect(actions.setPlanActive).not.toHaveBeenCalled();
  });
});
