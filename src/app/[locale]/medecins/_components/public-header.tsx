import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { getSessionState } from '@/shared/lib/auth/session';

import { Brand } from '../../_components/brand';
import { LocaleSwitcher } from '../../_components/topbar';

import { PublicContainer } from './public-container';

/**
 * Header of the public directory pages: brand (back to the directory) on the start side; on the end
 * side the patient's way in ("Espace patient", or "Mes rendez-vous" once signed in with a phone) and the
 * language. Sober on purpose: a border, no shadow.
 */
export async function PublicHeader() {
  const [t, session] = await Promise.all([getTranslations(), getSessionState()]);
  const signedInWithPhone = session.status === 'signed_in' && Boolean(session.session.phone);
  const link = signedInWithPhone
    ? { href: '/me', label: t('booking.myAppointments') }
    : session.status === 'anonymous'
      ? { href: '/patient/sign-in', label: t('auth.patientTitle') }
      : null;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <PublicContainer className="flex h-14 items-center gap-3 lg:h-16">
        <Link href="/medecins" className="focus-ring -ms-1 rounded-md p-1">
          <Brand />
        </Link>
        <div className="ms-auto flex items-center gap-1 sm:gap-2">
          {link ? (
            <Link
              href={link.href}
              className="focus-ring inline-flex h-9 items-center rounded-md px-3 text-small font-medium text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink"
            >
              {link.label}
            </Link>
          ) : null}
          <LocaleSwitcher />
        </div>
      </PublicContainer>
    </header>
  );
}
