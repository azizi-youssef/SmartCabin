'use client';

import { Check, ChevronsUpDown, Languages, LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSyncExternalStore, useTransition } from 'react';

import { Link, usePathname } from '@/i18n/navigation';
import { routing, type Locale } from '@/i18n/routing';
import { signOut } from '@/modules/identity/actions';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

const LOCALE_NAMES: Record<Locale, string> = { fr: 'Français', ar: 'العربية' };

function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

const isDarkTheme = () => document.documentElement.getAttribute('data-theme') === 'dark';

/**
 * Dark / light mode toggle. Reads the current theme from <html data-theme>,
 * persists the choice in a cookie (sc-theme) so the server can restore it on
 * the next load. Falls back to 'light' when no preference is recorded.
 */
export function ThemeToggle() {
  const t = useTranslations('common');
  // The theme lives on <html data-theme>: an external store, read as such (no state copy to keep in sync).
  const dark = useSyncExternalStore(subscribeTheme, isDarkTheme, () => false);

  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next === 'dark' ? 'dark' : '');
    document.cookie = `sc-theme=${next};path=/;max-age=31536000;samesite=lax`;
  };

  return (
    <Button variant="ghost" size="sm" onClick={toggle} aria-label={dark ? t('lightMode') : t('darkMode')}>
      {dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
    </Button>
  );
}

/** Language switch: same page in the other language; the choice persists (cookie). */
export function LocaleSwitcher() {
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const t = useTranslations('common');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="hidden sm:inline-flex">
          <Languages aria-hidden />
          <span className="sr-only">{t('language')}</span>
          <span className="hidden sm:inline">{LOCALE_NAMES[locale]}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {routing.locales.map((l) => (
          <DropdownMenuItem key={l} asChild>
            <Link href={pathname} locale={l} lang={l} hrefLang={l}>
              <Check aria-hidden className={cn(l === locale ? 'opacity-100' : 'opacity-0')} />
              {LOCALE_NAMES[l]}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface ClinicOption {
  slug: string;
  name: string;
}

/** Clinic switcher for multi-clinic users; a static name when there is only one clinic. */
export function ClinicSwitcher({ current, clinics, statusLabel }: { current: ClinicOption; clinics: ClinicOption[]; statusLabel?: string }) {
  const t = useTranslations('shell');
  const name = (
    <span className="grid min-w-0 text-start leading-tight">
      <span className="truncate text-body font-semibold text-ink">{current.name}</span>
      {statusLabel ? <span className="truncate text-caption text-ink-muted">{statusLabel}</span> : null}
    </span>
  );
  if (clinics.length < 2) return <div className="min-w-0">{name}</div>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="focus-ring -ms-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 hover:bg-surface-sunken">
        {name}
        <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-ink-subtle" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        <DropdownMenuLabel>{t('clinics')}</DropdownMenuLabel>
        {clinics.map((c) => (
          <DropdownMenuItem key={c.slug} asChild>
            <Link href={`/w/${c.slug}`}>
              <Check aria-hidden className={cn(c.slug === current.slug ? 'opacity-100' : 'opacity-0')} />
              <span className="truncate">{c.name}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Account menu: identity and sign-out (a Server Action). From `md` the trigger shows the person's name and
 * role beside the icon; below, only the icon, whose accessible name still carries both.
 */
export function AccountMenu({ identity, roleLabel, name }: { identity: string; roleLabel?: string; name?: string | null }) {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  // The accessible name is built from text, so it always contains what is on screen (an aria-label that
  // differed from the visible name would fail WCAG 2.5.3): "Menu du compte", then the name and role
  // (visible from md, read out below it).
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="md" className="max-w-64 gap-2 px-2">
          <UserRound aria-hidden className="size-5" />
          <span className="sr-only">{t('shell.accountMenu')}</span>
          {roleLabel ? <span className="sr-only md:hidden">{name ?? identity}, {roleLabel}</span> : null}
          <span className="hidden min-w-0 text-start leading-tight md:grid">
            <span className="truncate text-small font-medium text-ink">{name ?? identity}</span>
            {roleLabel ? <span className="truncate text-caption text-ink-muted">{roleLabel}</span> : null}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-56">
        <DropdownMenuLabel className="grid gap-0.5">
          <span>{t('shell.signedInAs')}</span>
          {name ? <span className="truncate text-small font-semibold text-ink">{name}</span> : null}
          <span dir="ltr" className="truncate text-small font-medium text-ink [unicode-bidi:plaintext]">
            {identity}
          </span>
          {roleLabel ? <span className="text-caption text-ink-muted">{roleLabel}</span> : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* Language entries — only shown on small screens where LocaleSwitcher is hidden */}
        <div className="sm:hidden">
          {routing.locales.map((l) => (
            <DropdownMenuItem key={l} asChild>
              <Link href={pathname} locale={l} lang={l} hrefLang={l}>
                <Check aria-hidden className={cn(l === locale ? 'opacity-100' : 'opacity-0')} />
                {LOCALE_NAMES[l as Locale]}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
        </div>
        <DropdownMenuItem
          disabled={pending}
          onSelect={(event) => {
            event.preventDefault();
            startTransition(() => signOut(locale));
          }}
        >
          <LogOut aria-hidden className="flip-rtl" />
          {t('common.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
