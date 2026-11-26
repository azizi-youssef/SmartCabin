import { useTranslations } from 'next-intl';

import { Skeleton } from '@/shared/ui/states';

/** Clinic page placeholder: header, activity strip, contacts and subscription panels. */
export default function PlatformClinicLoading() {
  const t = useTranslations('common');
  return (
    <div role="status" aria-label={t('loading')} aria-busy="true" className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-8 w-24 rounded-md" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs">
            <Skeleton className="h-5 w-32" />
            {Array.from({ length: 5 }, (_, r) => (
              <div key={r} className="flex justify-between gap-4">
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-3.5 w-40" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
