'use client';

import {
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  ListChecks,
  Menu,
  Activity,
  LifeBuoy,
  SlidersHorizontal,
  Palette,
  ScrollText,
  ReceiptText,
  Settings,
  Stethoscope,
  UserCog,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useLinkStatus } from 'next/link';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useState, type ReactNode } from 'react';

import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/shared/lib/cn';

import { Spinner } from './spinner';

const ICONS = {
  dashboard: LayoutDashboard,
  reception: ClipboardList,
  doctor: Stethoscope,
  patients: Users,
  clinics: Building2,
  portal: CalendarDays,
  design: Palette,
  team: UserCog,
  settings: Settings,
  services: ListChecks,
  schedules: CalendarClock,
  billing: ReceiptText,
  revenue: Wallet,
  analytics: BarChart3,
  subscription: CreditCard,
  plans: CreditCard,
  audit: ScrollText,
  support: LifeBuoy,
  preferences: SlidersHorizontal,
  monitoring: Activity,
  notifications: Bell,
} satisfies Record<string, LucideIcon>;

export type NavIcon = keyof typeof ICONS;

export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Exact match only (e.g. the dashboard root). */
  exact?: boolean;
}

export interface NavGroup {
  label?: string;
  items: NavItem[];
}

interface AppShellProps {
  brand: ReactNode;
  groups: NavGroup[];
  navLabel: string;
  /** Contents of the top bar (clinic, date, language, account). */
  topbar: ReactNode;
  /** Bottom of the navigation rail (signed-in identity). */
  sidebarFooter?: ReactNode;
  /** Workspace-wide notice under the top bar (e.g. clinic suspended). */
  banner?: ReactNode;
  labels: { openMenu: string; closeMenu: string };
  children: ReactNode;
}

/**
 * Shown on the end side of a rail link while its page is on the way (the router has not committed
 * the navigation yet). The short delay keeps prefetched, instant navigations from flashing it.
 */
function NavPending() {
  const { pending } = useLinkStatus();
  return pending ? (
    <Spinner className="ms-auto size-3.5 shrink-0 text-nav-ink-active transition-opacity delay-150 duration-200 starting:opacity-0" />
  ) : null;
}

/**
 * Application frame: navy navigation rail (inline-start), white top bar, canvas content area.
 * Desktop ≥ 1024px: fixed rail. Below: the rail becomes a drawer opened from the top bar.
 * Direction-aware: the rail sits on the right in Arabic.
 */
export function AppShell({ brand, groups, navLabel, topbar, sidebarFooter, banner, labels, children }: AppShellProps) {
  const pathname = usePathname();
  // The drawer remembers the page it was opened on, so navigating closes it (no effect needed).
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const setOpen = (next: boolean) => setOpenedOn(next ? pathname : null);

  // Derive the active page title from the nav groups — shown in the mobile topbar.
  const activeLabel = groups
    .flatMap((g) => g.items)
    .find((item) => (item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)))
    ?.label ?? null;

  const rail = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center border-b border-nav-line px-4">{brand}</div>
      <nav aria-label={navLabel} className="flex-1 overflow-y-auto px-2 py-3">
        {groups.map((group, gi) => (
          <div key={gi} className="mb-4 last:mb-0">
            {group.label ? (
              <p className="px-2 pb-1.5 text-caption font-medium uppercase tracking-wide text-nav-ink/70 [:lang(ar)_&]:normal-case [:lang(ar)_&]:tracking-normal">
                {group.label}
              </p>
            ) : null}
            <ul className="grid gap-0.5">
              {group.items.map((item) => {
                const Icon = ICONS[item.icon];
                const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'focus-ring relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-nav-ink transition-colors',
                        // Hover: a light wash only. Active: the stronger fill, bolder text and the accent bar.
                        active ? 'bg-nav-active font-semibold text-nav-ink-active' : 'hover:bg-nav-hover hover:text-nav-ink-active',
                      )}
                    >
                      {active ? <span aria-hidden className="absolute inset-y-1.5 start-0 w-1 rounded-full bg-accent-line" /> : null}
                      <Icon aria-hidden className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                      <NavPending />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      {sidebarFooter ? (
        // In development, Next.js floats its indicator over the bottom-start corner: keep the user block above it.
        <div className={cn('shrink-0 border-t border-nav-line px-4 pt-3', process.env.NODE_ENV === 'development' ? 'pb-16' : 'pb-4')}>{sidebarFooter}</div>
      ) : null}
    </div>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh bg-nav lg:block">{rail}</aside>

      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay lg:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 start-0 z-50 w-72 max-w-[85vw] bg-nav shadow-dialog lg:hidden">
            <DialogPrimitive.Title className="sr-only">{navLabel}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">{navLabel}</DialogPrimitive.Description>
            <DialogPrimitive.Close
              aria-label={labels.closeMenu}
              className="focus-ring absolute end-2 top-3 z-10 rounded-md p-1.5 text-nav-ink hover:bg-nav-hover hover:text-white"
            >
              <X aria-hidden className="size-4" />
            </DialogPrimitive.Close>
            {rail}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-3 sm:px-4 lg:px-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={labels.openMenu}
            className="focus-ring -ms-1 rounded-md p-2 text-ink-muted hover:bg-surface-sunken hover:text-ink lg:hidden"
          >
            <Menu aria-hidden className="size-5" />
          </button>
          {/* Active page label — mobile breadcrumb, hidden on desktop where the rail shows it */}
          {activeLabel ? (
            <span className="flex-1 truncate text-body font-semibold text-ink lg:hidden" aria-hidden>
              {activeLabel}
            </span>
          ) : null}
          {topbar}
        </header>
        {banner}
        <main id="main" tabIndex={-1} className="flex-1 px-4 py-5 outline-none sm:px-6 lg:py-6">
          <div className="mx-auto grid w-full max-w-[96rem] gap-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
