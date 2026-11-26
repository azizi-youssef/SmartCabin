import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { cn } from '@/shared/lib/cn';

/**
 * The tabs of a patient's file: the file itself, and (for those who hold the permission, or who could with
 * a stronger sign-in) the prescriptions. Real links, so each tab is a page of its own that can be bookmarked.
 */
export async function PatientTabs({ slug, patientId, active, showPrescriptions }: {
  slug: string;
  patientId: string;
  active: 'file' | 'prescriptions';
  showPrescriptions: boolean;
}) {
  if (!showPrescriptions) return null;
  const t = await getTranslations('patientTabs');
  const tabs = [
    { id: 'file', href: `/w/${slug}/patients/${patientId}`, label: t('file') },
    { id: 'prescriptions', href: `/w/${slug}/patients/${patientId}/prescriptions`, label: t('prescriptions') },
  ] as const;
  return (
    <nav aria-label={t('label')} className="border-b border-line">
      <ul className="-mb-px flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link
              href={tab.href}
              aria-current={tab.id === active ? 'page' : undefined}
              className={cn(
                'focus-ring inline-flex h-10 items-center border-b-2 px-4 text-body font-medium transition-colors',
                tab.id === active ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink',
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
