# SmartCabin — UI/UX Guidelines and Design System

| | |
| --- | --- |
| Status | Implemented (Phase 4). Source of truth: `src/styles/globals.css` (tokens) and `src/shared/ui/` (components) |
| Date | 2026-11-10 |
| Live reference | `/fr/design-system` and `/ar/design-system` (component gallery), `/fr/design-system/shell` (workspace frame). **Development only**: both return 404 in production |

---

## 1. Principles

1. **Operations first.** Screens are built around front-desk and doctor tasks: the next patient, today's agenda, booking in a few clicks. Information comes before decoration.
2. **Dense but readable.**
   - Body text: 14 px. Table rows: 40 px. Controls: 36 px.
   - One bordered surface per data region. **No grids of cards.**
   - Hierarchy comes from type, spacing and dividers.
3. **Calm and trustworthy.**
   - White and cool-neutral surfaces.
   - Deep navy for structure and primary actions; muted teal as the accent.
   - No gradients, no decorative illustrations, no shadows on resting surfaces.
4. **Honest data.**
   - Every figure comes from the database.
   - When there is nothing to show, the UI says why: empty state, error, or "service unavailable".
   - **A missing value is "—", never an invented number.**
5. **Bilingual by construction.**
   - French and Arabic share one interface, mirrored through logical CSS properties.
   - There is no hard-coded UI text.

---

## 2. Design tokens

All colors are CSS variables (`--sc-*`) mapped to Tailwind utilities through `@theme inline`. Components use **semantic** utilities only, such as `bg-surface`, `text-ink-muted` or `border-line`, never raw hex values.

### 2.1 Palette

| Role | Token / utility | Value | Use |
| --- | --- | --- | --- |
| Canvas | `bg-canvas` | `#f5f7f9` | App background behind surfaces |
| Surface | `bg-surface` | `#ffffff` | Tables, panels, dialogs |
| Surface muted / sunken | `bg-surface-muted` / `bg-surface-sunken` | `#fbfcfd` / `#eef1f4` | Table headers, hovers, skeletons |
| Line | `border-line` / `border-line-strong` | `#e1e6eb` / `#cbd3db` | Dividers / control borders |
| Ink | `text-ink` / `-muted` / `-subtle` | `#141c24` / `#4d5966` / `#687684` | Primary / secondary / tertiary text |
| Primary (navy) | `bg-primary` | `#10283b` | Primary buttons, selected slot |
| Navigation | `bg-nav` | `#10283b` | Navigation rail |
| Accent (teal) | `text-accent`, `bg-accent-soft`, `border-accent-line` | `#23766f` / `#eef7f6` / `#acd8d2` | Links, focus, current selection, "next patient" |
| Focus | `--sc-focus` | `#2f8f86` | The single focus ring (`focus-ring` utility) |
| Success | `text-success`, `bg-success-bg` | `#17663f` / `#eaf6ef` | Completed, active clinic |
| Warning | `text-warning`, `bg-warning-bg` | `#8a4f00` / `#fdf4e3` | Waiting for action, pending approval, overbooking |
| Danger | `text-danger`, `bg-danger-bg` | `#a61f29` / `#fcedee` | Errors, no-show, destructive actions |
| Info | `text-info`, `bg-info-bg` | `#1b578f` / `#ebf2fa` | Confirmed (scheduled), notices |

Every status text/background pair reaches at least 4.5:1 contrast. Status is **never** conveyed by color alone: badges always carry text, and errors carry an icon and text.

### 2.2 Status colors (one meaning, every screen)

| Appointment status | Tone | Reason |
| --- | --- | --- |
| `pending` (À confirmer) | warning | Someone must act |
| `confirmed` (Confirmé) | info | Scheduled |
| `checked_in` (Arrivé) | accent | In the building |
| `in_progress` (En consultation) | navy | With the doctor |
| `completed` (Terminé) | success | Done |
| `cancelled` (Annulé) | neutral | Inactive |
| `no_show` (Absent) | danger | Missed |

Clinic status uses the same tones: `pending_approval` warning, `active` success, `suspended` danger, `closed` neutral. The mapping lives in `modules/appointments/domain/status.ts` (`STATUS_TONE`) and is tested.

### 2.3 Typography

**Typefaces.** IBM Plex Sans + **IBM Plex Sans Arabic**. They are one family designed for both scripts, with matching proportions and weights 400/500/600. The fonts are self-hosted at build time (`next/font`).

| Utility | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `text-hero` | 32 / 44 | 600 | Hero title and figure of the public directory pages only, from `lg` (`text-display` below). One step above `display`, nowhere in the workspace |
| `text-metric` | 28 / 36 | 600 | The figures of the dashboard's day row (`MetricStrip dense`). 600 is the boldest weight the fonts load |
| `text-display` | 24 / 32 | 600 | Key figures (metric strip) |
| `text-title` | 20 / 28 | 600 | Page title (one per page) |
| `text-heading` | 16 / 24 | 600 | Section and dialog titles |
| `text-body` | 14 / 20 | 400 | Default UI text |
| `text-small` | 13 / 18 | 400 | Secondary lines, hints, errors |
| `text-caption` | 12 / 16 | 500 | Column headers, badges, labels |

**Typography rules:**
- Times, amounts and file numbers use **tabular figures** (`tabular`, or automatically inside `<time>`).
- Arabic gets a line-height of 1.6.
- Uppercase is used only for Latin navigation group labels, never in Arabic.

### 2.4 Spacing, size, radius, elevation

- **Spacing:** 4 px scale. Gaps used: 4/6/8/12/16/20/24 px. Page gutter: 16 px on phones, 24 px from `sm`.
- **Controls:** 32 px (`sm`), 36 px (default), 40 px (`lg`, auth forms). 44 px for one-time-code inputs.
- **Radius:** 4 px (badges), 6 px (controls), 8 px (surfaces, dialogs). No pills.
- **Logo:** `public/Logo_SmartCabin.png` on light surfaces; on the navy rail, `public/Logo_SmartCabin_inverse.png` (the same file with "Smart" in white: 15:1, "Cabin" teal: 6.6:1 on `--sc-nav`) directly on the background, never on a light box. Both come from `Brand` (`inverse` picks the dark-background file).
- **Elevation:** borders for resting surfaces. Shadows only for floating layers (`shadow-popover`, `shadow-dialog`).

---

## 3. Layout

| Breakpoint | Shell behaviour |
| --- | --- |
| < 1024 px | Top bar with a menu button; the navigation rail becomes a drawer on the **inline-start** side (right in Arabic) |
| ≥ 1024 px | Fixed 240 px navy rail + 56 px white top bar + canvas content (max 1536 px) |

- **Top bar:** clinic (switcher for multi-clinic users), today's date in the clinic's time zone, language, account menu.
- **Workspace banner:** directly under the top bar for clinic-wide conditions (pending approval, suspended).
- **Page structure:** `PageHeader` (meta, title, actions on the inline-end side) → `MetricStrip` (optional) → `Section`s.
- **Public directory pages (`/medecins`, `/medecins/<id>`):** one container for the header, the hero and the content (`PublicContainer`: `max-w-7xl` = 1280 px, gutter 16 px on phones, 24 px from `sm`, 32 px from `lg`), so their edges line up on any screen. Never a page-level `max-w-*` of its own: the first version capped each part at `max-w-5xl` (1024 px), which left 416 px unused on a 1440 px screen. Grid items that hold a scrollable row need `min-w-0`, or the parent grid uses `grid-cols-1` (`minmax(0, 1fr)`), so that row cannot widen the page.
- **Patient portal:** a mobile-first single column (max 672 px) with a light header.
- **Sign-in screens:** a centered 384 px panel.

---

## 4. Components (`src/shared/ui`)

| Component | File | Rules |
| --- | --- | --- |
| `Button` | `button.tsx` | Variants: `primary` (one per area), `secondary`, `ghost`, `danger`, `danger-outline`, `link`. `loading` disables and shows a spinner. Labels name the action ("Annuler le rendez-vous", never "OK") |
| `Input`, `Textarea`, `Select`, `Checkbox`, `Label` | `form-controls.tsx` | Native elements (keyboard, screen readers, mobile pickers, RTL). Select chevron on the inline end |
| `Field`, `FieldGrid` | `field.tsx` | Label + control + hint/error with `aria-describedby`, `aria-invalid`, `aria-required`. The error replaces the hint. At most two columns. **The direct child must be the control itself**, or a component that forwards its props to it (an input with an icon is an `IconInput`, never a wrapper div): `Field` puts the id and the ARIA attributes on that child |
| `Badge` | `badge.tsx` | Tones: neutral, info, success, warning, danger, accent, navy. Optional dot |
| `DataTable`, `TableFrame`, `TableSkeleton`, `CellStack` | `data-table.tsx` | 40 px rows, sticky header, caption, logical alignment, `hideBelow` for secondary columns, toolbar and footer inside the frame, skeleton with the same geometry |
| `Dialog`, `DialogContent` | `dialog.tsx` | Task dialogs: header, scrollable body, footer actions. Bottom sheet on phones |
| `ConfirmDialog` | `confirm-dialog.tsx` | Consequential actions (see §5.3) |
| `DropdownMenu*` | `dropdown-menu.tsx` | Menus (language, account, clinic switcher) |
| `ToastProvider`, `useToast` | `toast.tsx` | Short confirmation after an action; announced politely to screen readers |
| `EmptyState`, `ErrorState`, `UnavailableState`, `InlineAlert`, `Skeleton` | `states.tsx` | §5.4 |
| `PageHeader`, `Section`, `MetricStrip`, `DetailList`, `Avatar` | `layout.tsx` | Flat structure, not cards |
| `AppShell` | `app-shell.tsx` | Navigation rail, drawer, top bar, banner, main landmark |

**Module boundaries.** Lint enforces that design-system components never import business modules or Supabase. Domain-specific UI lives in `src/modules/<module>/ui/`, for example `AppointmentStatusBadge`, `BookingDialog`, `SlotPicker`, `CreatePatientDialog`.

---

## 5. Patterns

### 5.1 Tables

- One table per data region. The toolbar (day navigation, filters, search) sits inside the frame, and the footer (counts, notes) too.
- **Columns:**
  - the primary identity (patient) is flexible;
  - time and status have fixed widths;
  - secondary columns hide on small screens (`hideBelow`);
  - row actions sit at the end, with icons plus text from `xl`.
- **Row actions** are only those valid for the row's status (`availableActions`). The database validates them again.
- **Search** is server-side (`?q=`). A result list is capped at 50 rows, with a "refine your search" message instead of endless loading.
- Cancelled and absent rows are muted, not hidden.

### 5.2 Forms

- **Validation:**
  - React Hook Form + Zod, with **the same schema** as the Server Action (`modules/*/schemas.ts`);
  - validation on blur, then on change;
  - server errors are mapped to fields when possible, otherwise shown as one alert above the actions.
- **Structure:** short fieldsets with legends (Identity / Contact / Consents). Optional fields say "facultatif". Required fields carry a `*`.
- **Inputs:**
  - phones accept local formats (`06 12 34 56 78`) and are normalized to E.164 on the server;
  - phone and email fields are `dir="ltr"`, also in Arabic;
  - Arabic-name fields are `dir="rtl"`, also in French.
- **Bookings** carry an idempotency key generated when the dialog opens, so a double click cannot create two appointments.

### 5.3 Dialogs and confirmations

- **Task dialog** (`DialogContent`): forms and pickers. Title, short description, actions at the end of the footer: secondary (Annuler), then primary.
- **Confirmation** (`ConfirmDialog`), for cancel, no-show, suspend, close:
  - the title asks the question ("Annuler ce rendez-vous ?");
  - the description states the consequence ("Le créneau sera libéré ; l'annulation reste dans l'historique.");
  - the confirm button repeats the action;
  - the cancel button names the safe choice ("Garder le rendez-vous");
  - extra inputs (a reason) go inside, and confirm stays disabled until they are valid;
  - **on failure the dialog stays open and shows the error**, and it closes only on success;
  - destructive actions use the `danger` tone.

### 5.4 Loading, empty and error states

| State | Component | When | Content |
| --- | --- | --- | --- |
| Loading | `TableSkeleton`, `Skeleton`, `Button loading` | Client-side fetches (slots, patient lookup) and pending actions | Same geometry as the content; `aria-busy` |
| Page loading | `loading.tsx` from `page-skeleton.tsx` parts (`PageSkeleton`, `HeaderSkeleton`, `MetricStripSkeleton`, `SectionSkeleton`, `DetailsSkeleton`, `FormSkeleton`, `ListPanelSkeleton`, `CardGridSkeleton`) and `TableSkeleton` | Navigation to a page whose data is read on the server | The page's own frame, so the content replaces it without moving; one `role="status"` per page |
| Link pending | Spinner on the rail link (`useLinkStatus`) | A navigation the router has not committed yet | Appears after 150 ms, so prefetched navigations never flash it |
| Empty | `EmptyState` | A successful query with no rows | What is empty + the next useful action ("Créez un rendez-vous ou choisissez un autre jour.") |
| Error | `ErrorState` | A domain error code | Localized message from `errors.<CODE>`; never a raw database message |
| Forbidden | `ErrorState` | `FORBIDDEN` | "Votre rôle ne donne pas accès à cette page." |
| Unavailable | `UnavailableState` | Backend not configured or unreachable | Says so plainly; **no placeholder data** |

Data loaders return `Loaded<T>` (`ok | unavailable | error`), and pages render each case explicitly.

**Every page with server data has a `loading.tsx`.** Without one, a click keeps the previous page on screen until the new one is fully rendered. A placeholder applies to the whole segment below it, so:

- a list page with detail pages under it sits in a `(liste)` route group, with its own placeholder (`patients/(liste)`, `billing/(liste)`, `schedules/(liste)`). Otherwise, opening a detail page would first show the list's placeholder;
- the dashboard sits in `(tableau-de-bord)`, so its placeholder never shows for the other workspace pages.

Route groups do not change URLs. Links inside the app always use the locale-aware `Link` of `@/i18n/navigation`: a bare `next/link` to `/w/…` goes through the locale redirect on every click.

### 5.5 Feedback after actions

- Success: a toast ("Rendez-vous confirmé"), then `router.refresh()` reloads server data.
- Conflict (`STALE_STATE`, `SLOT_UNAVAILABLE`): the message explains, and the data is refreshed or the slot list reset.

---

### 5.6 Dashboard

The clinic dashboard (`/w/<clinic>`) is built by role, from records only:
- **Header actions:** verbs for the role's daily work ("Prendre un rendez-vous", "Dossiers patients", "Facturation"). Only one is primary, and none appears in a read-only clinic. **For a doctor the primary action is their day**, and it does what it says: "Ouvrir ma journée" (nothing started, or only planned) and "Reprendre ma journée" (paused) are buttons that run the console's own command (`openDay`, `resumeDay`) and then lead to the console; "Ma journée" (running or closed) is a link to it (`dayAction`, `dashboard/day-action.ts`). A read-only clinic or a role without `queue.manage_session` gets the link. Booking and patients are secondary. The same command is never offered twice on the screen: the queue card of a doctor-role member has no button and no "Ouvrir l'accueil" link (their queue is their console).
- **Said once:** the date is in the top bar (the page repeats it only below `md`, where the top bar hides it); the clinic is in the top bar only; "Prendre un rendez-vous" is the header's action only, never again in an empty list. For a practitioner-only member the scope is a discreet label beside the title ("Périmètre : mes rendez-vous", a `Tooltip` with the full sentence, also read by screen readers), not a full-width banner.
- **One `MetricStrip dense` for today:** five cards (Rendez-vous du jour, À venir, En clinique, Terminés, Annulés), plus today's collected money for roles that may see revenue. "Rendez-vous du jour" counts what is still part of the day (everything not cancelled; "Annulés" has its own card, so the first card does not repeat it); the no-show rate is a measure over days, so it lives in "7 derniers jours" only. Figure 28 px / 600, label 13 px, one reserved line under the figure so all cards have one height. **A zero recedes** (`quiet`: `ink-subtle` at weight 500, 4.3:1, fine for 28 px text), so the eye lands on the figures that are not zero; a toned figure (green "Terminés") is never muted. The strip has the page's surface language (8 px corners, border, no shadow; the regular strip of the other pages keeps its own). A linked card is a stretched link in its term (a definition list holds only `dt`/`dd` groups). Rows are filled, never left with a cell next to an empty one (`denseSpan`): 5 on a line from `xl`; 3 + 2 (the last two share the row) from `sm`; 2 + 2 + 1 (the last spans the row) below.
- **"À traiter":** one list of links, most urgent first (danger, then warning, then info). Each item has an icon, a title and the consequence in one line. With nothing to do it is one quiet line with a check icon, not a box (nothing to do is not an event); it never shows a count of 0.
- **"Files d'attente":** each doctor's day: status badge, waiting count, ticket in consultation, announced delay. With no day open, the card offers "Ouvrir la journée de consultation": for an owner who is also a practitioner it is the console's own command (`FlowButton` openDay), for reception and admins a link to reception; for a doctor-role member the card only says so (the header has the button).
- **"7 derniers jours":** each value with its change against the 7 days before, worded by `formatDelta` (`trend.ts`): below 10 in the previous period the difference ("+1 par rapport aux 7 jours précédents", never "+100 %"), from 10 a percentage, "inchangé (0)" when both are equal, nothing when the previous period has no data. An arrow plus a sentence carries the meaning, colored by good or bad news (more no-shows is bad), never by direction alone. The panel opens with **a chart of the seven days**: the week's appointments and their change as its header (the same K1 figure, so it is not repeated as a row), then one bar per day, today in the accent colour, the others navy, an empty day a pale empty slot (`weekBars`, `dashboard/week-chart.ts`, from `kpi_operational` grouped by day: a day with no row is a zero, and the bars add up to the total above them). The bars are decorative; each day is a list item with a sentence for assistive technology ("mercredi 25 novembre 2026 : aucun rendez-vous"). Under it, rows of label + change on the start side and the figure on the end side, all one height (`dt`/`dd` are direct children of the row). "Pas de période précédente comparable" is said once for the panel, only when there is no data for the previous period.
- **Day progress:** under "Rendez-vous du jour", one 8px meter (teal fill on a lighter teal track, 3.5:1 between them) with its sentence ("4 terminés sur 10 attendus", cancellations excluded); the sentence carries the figures, the bar is hidden from assistive technology. A tone colors a figure only when it means something ("Terminés" is green only above 0).
- **Next appointments:** the next expected patient (pending or confirmed, not someone already in the clinic) carries an accent "Suivant" badge and row; the section links to the full day (reception, or the doctor's console for a practitioner-only member) and says how many more come later. **With none left today the list shows what comes next**: the next five pending or confirmed appointments of the following days (`loadUpcomingAppointments`, same table and RLS as the day's list), each time with its day above it, no "Suivant" mark (that is for today's next patient) and no doctor column for a doctor (it would repeat their name). Only when nothing is ahead either does the empty state say so, with no button of its own (the header has the action).
- **Order:** one column below `xl`: "À traiter", the day, the queues, the week. From `xl`, two: "À traiter", the day and the queues on the start side, the week on the end side, so neither column ends far before the other. Without a week panel (no `analytics.operational`) the start column takes the whole width.
- **Secondary text** on the page background uses `text-ink-muted` (6.6:1); `text-ink-subtle` (4.3:1 on the `#f5f7f9` canvas) is for icons and placeholders only. Nothing is under 12 px.
- **Notes in panels** (nothing today, panel unavailable) share one look: icon, one line, inside the panel's frame.
- **Loading:** each panel streams in on its own (`Suspense`), behind a placeholder of the same geometry, so a slow query never blocks the page.

### 5.6b Platform administration

- **Key figures as cards (exception to §8):** the platform console is the one place that uses a grid of `StatCard`s instead of a `MetricStrip`, because each figure is a separate entry point to its own list. Each card has an icon tile, a label, the value and one line saying what it counts or what to do; the tone colors the icon tile only (warning or danger when something waits), the value stays ink. A card that leads somewhere is a link with a hover lift of 1 px and the focus ring (no lift with reduced motion). 1 column on small phones, 2, then 3, then one row from `2xl`.
- **Clinics (`/platform`):** six cards (registered clinics, waiting for approval, trials ending within 7 days, unpaid subscriptions with the amount to collect, MRR with the paying count, plan requests); "À valider" first when clinics wait (oldest first, owner name, e-mail and phone, approve or reject with a reason); one filter panel: follow-up chips with counts, then one GET form (text: name, slug, e-mail, city or owner; account status; subscription status; plan; creation dates; sort order), "Appliquer" and "Tout effacer". Every filter and the sort order live in the address bar, so a list can be shared and survives a refresh. The table (from `md`) has sortable headers (name, appointments over 30 days, creation date; `aria-sort` on the column) and one `⋯` menu per row: view, edit details, manage subscription, activity history, then the status changes (each confirmed; refusal and closure in red; suspension, refusal and closure need a reason of 3+ characters). Below `md` each clinic is a card with the same fields and menu, so nothing scrolls sideways. Result count, "1–25 sur 60" and pages under the list.
- **Clinic page:** status and its reason, the open plan request with the owner's note, activity counts, contacts and owners (mailto, tel), "Modifier" (organization details only, same rules as the clinic's own settings; opened directly by the list's menu with `?modifier=1`), subscription with usage against the plan's limits (red past a limit, "sans limite" when the plan sets none), management forms (the period start defaults to the current period's first day), the last 12 subscriptions, and the activity history (organization changes, field names only, actor shown as platform, clinic team or system).
- **Plans (`/platform/plans`):** three cards (active plans, subscribed clinics with the paying count, MRR); then "Formules commerciales" (offered to clinics) and "Formules internes" (assigned by the platform only) as two separate lists, each plan with its price, limits (doctors, team, SMS per month; one "Limites" column below `xl`), grace period, subscribed clinics (a link to the clinics list filtered by the plan), status (active or retired) and a `⋯` menu: edit, view subscriptions, view usage (clinics by subscription status, MRR, clinics at a limit), retire or reactivate (confirmed, says the subscriptions are kept). A plan is never deleted. The trial plan given to new clinics is marked and cannot be retired from the menu.
- **Loading:** each platform page has a skeleton with its own geometry (`loading.tsx`).

### 5.7 Doctor directory and appointment progress

- **Directory (`/medecins`):** top to bottom, all inside `PublicContainer` (1280 px):
  - **Hero:** the eyebrow, the title (`text-display`, `text-hero` from `lg`), one sentence, and a figure block with the number of listed doctors, of clinics and of cities (counts from the database, nothing invented). A very light gradient of design tokens; no illustration.
  - **Search panel** (`role="search"`, one bordered surface): the text field and "Rechercher" (44 px), then the five filters (city, clinic, availability window, price ceiling, sort) in one balanced row from `lg`, 3 columns at `md`, 2 or 1 below. Below `md` the filters sit behind a "Filtres" button (`aria-expanded`, with the number of filters set on it); that button needs JavaScript, while the text search and the specialty links work without it. Everywhere else it is a plain GET form that also works without JavaScript.
  - **Specialty filters** as links (each with its count, the active one marked `aria-current`): rounded rectangles, never pills; one scrollable row on phones, wrapping from `lg`.
  - **Active filters** as tags under them, each a link that removes only that filter (`aria-label` "Retirer le filtre : Ville : Nador"), plus "Effacer la recherche et les filtres". They stay visible when the panel is folded.
  - **Results:** the count, the time of the last availability check, the doctors (sections per specialty when sorted by specialty, one list otherwise) in a grid of 1, 2 (`sm`) then 3 (`lg`) columns, with "Précédent / Page x sur y / Suivant".
  - Every filter lives in the address bar (public data only), so a search can be shared.
  - **Doctor card** (bordered surface, 8 px radius, no shadow at rest, a darker border and a light shadow on hover): initials in a circle (no photo is stored), name, specialty; the availability; the clinic and its address; the lowest online price; two 40 px actions, "Voir le profil" and "Prendre rendez-vous" (primary) when a free slot is known, otherwise "Voir le cabinet". No rating, review or certification: the data holds none. Availability has three wordings: the next free slot ("aujourd'hui", "demain" or the date, in the clinic's time zone), "no online slot in the next 14 days", or "see the clinic's page" when it was not checked recently.
  - **States:** while the page loads, `loading.tsx` shows the header, hero, panel, specialty row and a grid of card placeholders with the real geometry; while a search runs, only the results area shows its placeholder (`Suspense` keyed by the search), the panel and the tags staying where they are; an error state with a retry link; the no-match and beyond-the-last-page states with their reset links; the empty directory state.
- **Doctor profile (`/medecins/<id>`):** a back link to the directory; one bordered block with initials, name, specialty, clinic, address, phone, the next free slot (live) and "Prendre rendez-vous"; then "Disponibilités en ligne" (service links when there are several, a strip of the 14 days, each with its slot count, a day without slots shown but not clickable, and the selected day's slots as links that open the booking page with the doctor, service and slot chosen), "Tarifs en ligne" and "Horaires de consultation" (seven weekdays from Monday, "Pas de consultation" when none). Plain links, no JavaScript needed. The booking page selects a chosen slot only if the server still offers it, otherwise it says the slot was taken. Directory cards carry "Voir le profil" next to the booking action.
- **Progress tracker ("Mes rendez-vous"):** five steps (Demandé → Confirmé → À l'accueil → En consultation → Terminé) as an ordered list. A step's state is carried by its icon (check, dot, empty ring), its text weight and a screen-reader word, never by color alone; the current step has `aria-current="step"`. One sentence under it says what happens next. Cancelled and missed appointments show their status badge instead. The page refreshes itself every minute while an appointment is close or under way.

## 6. Localization and RTL

- **Locales and routing:**
  - `fr` (default) and `ar` live in the URL (`/fr/…`, `/ar/…`);
  - the choice persists in the `SC_LOCALE` cookie;
  - the language switch keeps the current page.
- **Dictionaries:**
  - `messages/fr.json` and `messages/ar.json`;
  - a test enforces identical keys, identical ICU placeholders, no empty message, and Arabic script in more than 90 % of the Arabic messages;
  - Arabic plurals use the full CLDR categories (`zero/one/two/few/many/other`).
- **Direction:**
  - `<html lang dir>` is set per locale, and Radix `Direction.Provider` mirrors menus and dialogs;
  - layout uses logical utilities only (`ms-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `border-e`);
  - directional icons (chevrons, sign-out arrow) use `flip-rtl`.
- **Numbers and dates:**
  - Western digits in both languages (`fr-MA-u-nu-latn`, `ar-MA-u-nu-latn`, decision A16);
  - 24-hour clock;
  - dates and times are always formatted in the **clinic's** time zone (`shared/lib/format.ts`);
  - money is MAD from decimal strings.
- **Mixed-direction text:** emails, phone numbers and slugs are isolated with `dir="ltr"` inside Arabic text.
- **Arabic copy** must be reviewed by a native speaker before the pilot (audit R13).

---

## 7. Accessibility checklist (applied)

- [x] Skip link to `#main`; landmarks (`nav` with a label, `main`, `header`).
- [x] One visible focus treatment (`focus-ring`, teal) on every interactive element.
- [x] Native form controls; labels wired; errors announced (`role="alert"`) and tied by `aria-describedby`.
- [x] Tables have captions, `scope="col"` headers, and text alternatives for icon-only buttons.
- [x] Dialogs trap focus, close on Escape, and have titles and descriptions (Radix).
- [x] Status = text + color. Contrast ≥ 4.5:1 for text pairs.
- [x] `prefers-reduced-motion` disables animations.
- [ ] Formal axe and screen-reader audit: to run once the workspaces are connected to a live backend (Phase 7).

---

## 8. What we avoid (and what we do instead)

| Avoid | Instead |
| --- | --- |
| Grids of KPI cards | One `MetricStrip` with dividers (only exception: the platform console, §5.6b) |
| Card around every heading | Flat `Section` with space; one bordered surface per data region |
| Decorative gradients, glows, illustrations | Flat surfaces, a single accent color |
| Sample charts or invented statistics | Counts computed from records; "—" when not measurable |
| Generic "Submit/OK" buttons | Verb + object ("Créer le rendez-vous") |
| Buttons for features that do not exist yet | No button; a one-line note where the next module will appear (e.g. check-in arrives with SmartFlow) |
| Physical left/right CSS | Logical properties; direction-independent centering only |
