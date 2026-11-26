import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { Button } from '@/shared/ui/button';

/** Previous / next links with "Page 2 of 5", for the platform lists (the page lives in the address bar). */
export async function Pager({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (page: number) => string }) {
  if (pages <= 1) return undefined;
  const t = await getTranslations('platform');
  return (
    <nav aria-label={t('pagination')} className="flex w-full items-center justify-between gap-2">
      {page > 1 ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={hrefFor(page - 1)} rel="prev"><ChevronLeft aria-hidden className="size-4 flip-rtl" />{t('previous')}</Link>
        </Button>
      ) : <span />}
      <span className="tabular">{t('pageOf', { page, pages })}</span>
      {page < pages ? (
        <Button asChild variant="ghost" size="sm">
          <Link href={hrefFor(page + 1)} rel="next">{t('next')}<ChevronRight aria-hidden className="size-4 flip-rtl" /></Link>
        </Button>
      ) : <span />}
    </nav>
  );
}
