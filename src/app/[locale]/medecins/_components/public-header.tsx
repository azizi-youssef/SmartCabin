import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { getSessionState } from '@/shared/lib/auth/session';

import { Brand } from '../../_components/brand';
import { LocaleSwitcher } from '../../_components/topbar';

/** Header of the public directory pages: brand (back to the directory), language, "Mes rendez-vous" for patients. */
export async function PublicHeader() {
  const [t, session] = await Promise.all([getTranslations(), getSessionState()]);
  const signedInWithPhone = session.status === 'signed_in' && Boolean(session.session.phone);
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4">
        <Link href="/medecins" className="focus-ring rounded-md"><Brand /></Link>
        <div className="ms-auto flex items-center gap-1">
          <LocaleSwitcher />
          {signedInWithPhone ? (
            <Link href="/me" className="focus-ring rounded-sm px-2 text-small font-medium text-accent hover:underline">{t('booking.myAppointments')}</Link>
          ) : null}
        </div>
      </div>
    </header>
  );
}
