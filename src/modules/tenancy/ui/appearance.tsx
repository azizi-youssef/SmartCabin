'use client';

import { Moon, Sun } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useSyncExternalStore, useTransition, type ReactNode } from 'react';

import { usePathname, useRouter } from '@/i18n/navigation';
import { routing, type Locale } from '@/i18n/routing';
import { cn } from '@/shared/lib/cn';

type Theme = 'light' | 'dark';
const LOCALE_NAMES: Record<Locale, string> = { fr: 'Français', ar: 'العربية' };

/* The theme lives on <html data-theme> (set by the server from the sc-theme cookie): an external store. */
function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}
const readTheme = (): Theme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : '');
  document.cookie = `sc-theme=${theme};path=/;max-age=31536000;samesite=lax`;
}

/**
 * Appearance of the application for the person signed in (not the clinic): theme and language.
 * Both are remembered by cookie on this device and apply at once, with no save button.
 */
export function AppearanceSettings() {
  const t = useTranslations('settings.appearance');
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => 'light' as Theme);

  return (
    <div className="grid gap-6 rounded-lg border border-line bg-surface p-4 sm:p-5 md:grid-cols-2">
      <Choice
        legend={t('theme')}
        hint={t('themeHint')}
        name="theme"
        value={theme}
        onChange={(next) => applyTheme(next as Theme)}
        options={[
          { value: 'light', label: t('light'), icon: <Sun aria-hidden className="size-4" /> },
          { value: 'dark', label: t('dark'), icon: <Moon aria-hidden className="size-4" /> },
        ]}
      />
      <Choice
        legend={t('language')}
        hint={t('languageHint')}
        name="language"
        value={locale}
        disabled={pending}
        onChange={(next) => startTransition(() => router.replace(pathname, { locale: next as Locale }))}
        options={routing.locales.map((l) => ({ value: l, label: LOCALE_NAMES[l as Locale], lang: l }))}
      />
    </div>
  );
}

function Choice({ legend, hint, name, value, options, onChange, disabled }: {
  legend: string;
  hint: string;
  name: string;
  value: string;
  options: Array<{ value: string; label: string; icon?: ReactNode; lang?: string }>;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <fieldset className="grid min-w-0 content-start gap-2" aria-describedby={hintId} disabled={disabled}>
      <legend className="text-small font-medium text-ink">{legend}</legend>
      <p id={hintId} className="text-small text-ink-muted">{hint}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'focus-within:ring-2 focus-within:ring-accent inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-3 text-body transition-colors',
              value === o.value ? 'border-primary bg-primary text-primary-fg' : 'border-line-strong bg-surface text-ink hover:bg-surface-sunken',
              disabled && 'cursor-not-allowed opacity-60',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.icon}
            <span lang={o.lang}>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
