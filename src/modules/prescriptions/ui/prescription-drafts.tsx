import { FileClock } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { can, type Workspace } from '@/modules/tenancy/workspace';
import { formatDateTime } from '@/shared/lib/format';
import { Section } from '@/shared/ui/layout';

import { loadMyDrafts } from '../queries';

/**
 * The doctor's own prescription drafts, on the doctor's page: who it is for and when it was last saved,
 * nothing of the content. Shown only to someone who may prescribe; if the database says they may not
 * (an owner who is not a practitioner), or there is nothing to continue, it shows nothing.
 */
export async function PrescriptionDrafts({ workspace }: { workspace: Workspace }) {
  if (!can(workspace, 'prescriptions.write') || workspace.clinic.status === 'suspended') return null;
  const drafts = await loadMyDrafts(workspace.clinic.id);
  if (drafts.status !== 'ok' || drafts.data.length === 0) return null;
  const t = await getTranslations('prescriptions');
  const locale = (await getLocale()) as Locale;
  return (
    <Section id="prescription-drafts" title={t('draftsTitle')} description={t('draftsHint')}>
      <ul className="grid divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {drafts.data.map((d) => (
          <li key={d.id}>
            <Link
              href={`/w/${workspace.clinic.slug}/patients/${d.patientId}/prescriptions/${d.id}`}
              className="focus-ring flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-sunken"
            >
              <span className="flex items-center gap-2 font-medium text-ink"><FileClock aria-hidden className="size-4 text-warning" />{d.patientName}{d.version > 1 ? ` · ${t('versionN', { version: d.version })}` : ''}</span>
              <span className="tabular text-small text-ink-muted">{formatDateTime(locale, d.updatedAt, workspace.clinic.timezone)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
