'use client';

import { Stethoscope } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useTransition, type ReactNode } from 'react';

import { useRouter } from '@/i18n/navigation';
import { resumeDay, openDay } from '@/modules/reception/flow-actions';
import { Button } from '@/shared/ui/button';
import { useToast } from '@/shared/ui/toast';

/**
 * The doctor's main button when their day is not running yet: one click opens (or resumes) it with the
 * same command as the console, then leads to the console. The database decides whether it is allowed;
 * a refusal is said in a toast and the doctor stays here.
 */
export function DayActionButton({ kind, id, href, children }: { kind: 'open' | 'resume'; id: string; href: string; children: ReactNode }) {
  const t = useTranslations();
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="primary"
      loading={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await (kind === 'open' ? openDay(id) : resumeDay(id));
          if (!result.ok) {
            toast({ tone: 'danger', title: t(`errors.${result.code}`) });
            return;
          }
          toast({ tone: 'success', title: t(kind === 'open' ? 'queue.done.openDay' : 'queue.done.resumeDay') });
          router.push(href);
        })
      }
    >
      <Stethoscope aria-hidden />
      {children}
    </Button>
  );
}
